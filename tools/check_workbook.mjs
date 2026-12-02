// Checks that a Job Search Tracker workbook still fits the agent. Read-only: it never changes a workbook.
//
//   node tools/check_workbook.mjs                        both OneDrive workbooks in private/workbook_ids.json
//   node tools/check_workbook.mjs --workbook <item id>   one OneDrive workbook
//   node tools/check_workbook.mjs --file tracker.xlsx    a local file (for example the template)
//
// OneDrive workbooks are read through Microsoft Graph with your n8n "Microsoft Excel" credential: a temporary
// n8n workflow (deleted when it finishes, tools/n8n_temp.mjs) asks Graph for the file's details and a short-lived download link, and the file is read in
// memory (Graph cannot list drop-down lists, so the file itself is read). The credential id comes from
// --credential <id> or private/credentials.json. Needs n8n (N8N_BIN, default /usr/local/lib/node_modules/n8n/bin/n8n).
//
// Prints PASS or FAIL for: every table and header in sample-data/workbook_schema.json (ControlTbl included);
// headers in row 1 of each agent table; no formulas or merged cells in Target Companies; the file is still
// .xlsx; every drop-down list on a column the agent writes contains the values the agent writes there.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { runTemp } from './n8n_temp.mjs';

// a shared formula moved from one cell to another: relative references shift by the same rows and columns ($ parts stay);
// text in quotes, function names, table references ([...]) and sheet names are left alone
const colName = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const shiftFormula = (fx, from, to) => {
  const [, fc, fr] = from.match(/^([A-Z]+)(\d+)$/), [, tc, tr] = to.match(/^([A-Z]+)(\d+)$/);
  const dc = colNum(tc) - colNum(fc), dr = +tr - +fr;
  return fx.split(/("(?:[^"]|"")*"|\[[^\]]*\])/).map((part, i) => i % 2 ? part : part.replace(/(^|[^A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_])/g,
    (m, pre, dcol, col, drow, row) => pre + dcol + (dcol ? col : colName(colNum(col) + dc)) + drow + (drow ? row : +row + dr))).join('');
};

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'sample-data/workbook_schema.json'), 'utf8'));
const AGENT_TABLES = ['pipeline', 'outreach', 'targets', 'holds', 'runs', 'suppression'];

// ---------- the values the agent writes (from Config) ----------
function agentValues() {
  const src = fs.readFileSync(path.join(ROOT, 'src/nodes/config.js'), 'utf8');
  const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
  const C = new Function('$input', '$execution', '$now', '$', src)(one({ mode: 'live' }), { mode: 'test' },
    { toFormat: () => '2026-01-01', toMillis: () => Date.now() }, () => one({}))[0].json;
  const S = C.pipeline_values, T = C.targets, tracks = Object.keys(C.tracks);
  const markets = [...S.markets, 'Other'];
  return {
    pipeline: { 'Status': [S.status, 'Expired', 'Not accepting applications'], 'Track': tracks, 'Market': markets, 'Tier': ['A', 'B'],
      'Source': [...new Set([...S.sources.map(s => s[1]), 'Company site', 'Other'])], 'Visa Sponsored?': ['Yes', 'No', 'Unknown'],
      'CV Version': [S.cv_version.A, ...new Set([...tracks, ...Object.values(C.cv_master_by_title || {}).flatMap(Object.values)])] },   // each track's own master (a product analyst writes BA)
    outreach: { 'Type': ['Hiring manager', 'Hiring team', 'Recruiter', 'Alumni'], 'Market': markets, 'Channel': ['Email', 'LinkedIn'],
      'Ask Variant': Object.keys(C.ab_test.asks.hiring_manager) },
    // Target Companies: the agent writes a Market only for companies it adds from discovery
    targets: { 'Market': [...new Set(C.discovery.searches.map(x => x.market))], 'Track Fit': [...tracks, 'Multiple'], 'Hires Expats / Sponsors?': ['Yes', 'No', 'Check', 'Verify'],
      'Contact Found?': ['Yes', 'No'], 'Status': [T.first[0], T.after_research] },
    control: { 'Agent': SCHEMA.control.values.Agent }
  };
}

// ---------- reading an .xlsx (a zip of XML files) ----------
function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const files = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.slice(start, start + size);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    p += 46 + nameLen + extra + comment;
  }
  return files;
}
const ent = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(d)).replace(/&amp;/g, '&');
const attr = (tag, a) => { const m = tag.match(new RegExp('\\b' + a + '="([^"]*)"')); return m ? ent(m[1]) : null; };
const colNum = s => s.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const parseRef = r => { const m = r.replace(/\$/g, '').match(/^([A-Z]+)?(\d+)?(?::([A-Z]+)?(\d+)?)?$/); if (!m) return null;
  return { c1: m[1] ? colNum(m[1]) : 1, r1: m[2] ? +m[2] : 1, c2: m[3] ? colNum(m[3]) : (m[1] && !m[3] && m[4] === undefined && r.includes(':') ? 16384 : (m[1] ? colNum(m[3] || m[1]) : 16384)), r2: m[4] ? +m[4] : (m[2] && !r.includes(':') ? +m[2] : 1048576) }; };

function readWorkbook(buf) {
  const f = unzip(buf);
  const txt = n => (f[n] ? f[n].toString('utf8') : '');
  const shared = [...txt('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => ent([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
  const wbx = txt('xl/workbook.xml');
  const rels = Object.fromEntries([...txt('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const names = Object.fromEntries([...wbx.matchAll(/<definedName\b([^>]*)>([^<]*)<\/definedName>/g)].map(m => [attr(m[1], 'name'), ent(m[2])]));
  const sheets = {};
  for (const m of wbx.matchAll(/<sheet\b[^>]*\/>/g)) {
    const name = attr(m[0], 'name'), target = rels[attr(m[0], 'r:id')];
    const file = 'xl/' + target.replace(/^\/?xl\//, '');
    const xml = txt(file);
    const srels = Object.fromEntries([...txt(file.replace(/worksheets\//, 'worksheets/_rels/') + '.rels').matchAll(/<Relationship\b[^>]*>/g)].map(r => [attr(r[0], 'Id'), attr(r[0], 'Target')]));
    const cells = {};
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1], 'r'), t = attr(c[1], 't'), inner = c[2] || '';
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const is = (inner.match(/<is>([\s\S]*?)<\/is>/) || [])[1];
      const value = t === 's' ? shared[+v] : t === 'inlineStr' ? ent([...(is || '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')) : v != null ? ent(v) : '';
      const ftag = (inner.match(/<f\b[^>]*>/) || [''])[0];
      cells[ref] = { value, formula: /<f\b/.test(inner), fx: /\/>$/.test(ftag) ? '' : ent((inner.match(/<f\b[^>]*>([\s\S]*?)<\/f>/) || [])[1] || ''),
        si: /t="shared"/.test(ftag) ? attr(ftag, 'si') : '' };
    }
    // Excel saves a filled-down formula once ("shared", on its first cell) and leaves the other cells pointing at it:
    // rebuild each one by moving the first cell's relative references
    const master = {};
    for (const [ref, c] of Object.entries(cells)) if (c.si && c.fx) master[c.si] = { ref, fx: c.fx };
    for (const [ref, c] of Object.entries(cells)) if (c.si && !c.fx && master[c.si]) c.fx = shiftFormula(master[c.si].fx, master[c.si].ref, ref);
    const tables = [...xml.matchAll(/<tablePart\b[^>]*\/>/g)].map(tp => {
      const tf = 'xl/' + srels[attr(tp[0], 'r:id')].replace(/^(\.\.\/|\/xl\/)/, '');
      const tx = txt(tf);
      return { name: attr(tx.match(/<table\b[^>]*>/)[0], 'displayName') || attr(tx.match(/<table\b[^>]*>/)[0], 'name'), ref: attr(tx.match(/<table\b[^>]*>/)[0], 'ref'),
        columns: [...tx.matchAll(/<tableColumn\b([^>]*?)(\/>|>([\s\S]*?)<\/tableColumn>)/g)].map(c => ({ name: attr(c[1], 'name'), formula: /calculatedColumnFormula/.test(c[3] || '') })) };
    });
    const dvs = [];
    for (const d of xml.matchAll(/<dataValidation\b([^>]*)>([\s\S]*?)<\/dataValidation>/g)) {
      if (attr(d[1], 'type') !== 'list') continue;
      dvs.push({ sqref: attr(d[1], 'sqref') || ent((d[2].match(/<xm:sqref>([\s\S]*?)<\/xm:sqref>/) || [])[1] || ''),
        formula: ent((d[2].match(/<formula1>(?:<xm:f>)?([\s\S]*?)(?:<\/xm:f>)?<\/formula1>/) || [])[1] || '') });
    }
    for (const d of xml.matchAll(/<x14:dataValidation\b([^>]*)>([\s\S]*?)<\/x14:dataValidation>/g)) {
      if (attr(d[1], 'type') !== 'list') continue;
      dvs.push({ sqref: ent((d[2].match(/<xm:sqref>([\s\S]*?)<\/xm:sqref>/) || [])[1] || ''), formula: ent((d[2].match(/<xm:f>([\s\S]*?)<\/xm:f>/) || [])[1] || '') });
    }
    sheets[name] = { cells, tables, dvs, merged: [...xml.matchAll(/<mergeCell\b[^>]*\/>/g)].map(m => attr(m[0], 'ref')) };
  }
  return { sheets, names, macros: !!f['xl/vbaProject.bin'], ok: !!f['xl/workbook.xml'] };
}

// the items of a list drop-down: "a,b,c", a range (Lists!$A$2:$A$9) or a defined name pointing at one
function listItems(wb, sheetName, formula) {
  let fx = formula.replace(/^=/, '').trim();
  if (/^".*"$/.test(fx)) return fx.slice(1, -1).split(',').map(s => s.trim());
  if (wb.names[fx]) fx = wb.names[fx].replace(/^=/, '');
  const m = fx.match(/^(?:'?((?:[^'!]|'')+)'?!)?(\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)$/);
  if (!m) return null;
  const sh = wb.sheets[(m[1] || sheetName).replace(/''/g, "'")];
  const r = parseRef(m[2]);
  if (!sh || !r) return null;
  const out = [];
  for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) {
    let ref = '', n = col; while (n > 0) { ref = String.fromCharCode(65 + ((n - 1) % 26)) + ref; n = Math.floor((n - 1) / 26); }
    const v = (sh.cells[ref + row] || {}).value;
    if (v !== undefined && v !== '') out.push(String(v).trim());
  }
  return out;
}

// ---------- the checks ----------
function check(label, wb, file) {
  let fails = 0;
  const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
  console.log(`\n=== ${label}`);
  ok(/\.xlsx$/i.test(file.name || '') && wb.ok && !wb.macros && (!file.mimeType || /spreadsheetml\.sheet$/.test(file.mimeType)),
    `the file is still .xlsx (${file.name || 'unnamed'})`);
  const values = agentValues();
  const allTables = Object.entries(wb.sheets).flatMap(([s, sh]) => sh.tables.map(t => ({ ...t, sheet: s })));
  for (const [key, spec] of Object.entries(SCHEMA).filter(([k]) => !k.startsWith('_'))) {
    const t = allTables.find(x => x.name === spec.table);
    if (!t) { ok(false, `${spec.table} exists (on ${spec.sheet})`); continue; }
    const want = [...spec.columns, ...spec.agent_columns];
    const have = t.columns.map(c => c.name);
    const missing = want.filter(c => !have.includes(c));
    ok(t.sheet === spec.sheet && !missing.length, `${spec.table} on ${spec.sheet} has every header the agent expects` + (missing.length ? ` (missing: ${missing.join(', ')})` : '') + (t.sheet !== spec.sheet ? ` (found on ${t.sheet})` : ''));
    const r = parseRef(t.ref.split(':')[0]);
    if (AGENT_TABLES.includes(key)) ok(r.r1 === 1, `${spec.table}: the header is in row 1 (table at ${t.ref})`);
    else console.log(`     ${spec.table} is at ${t.sheet}!${t.ref}`);
    const sh = wb.sheets[t.sheet];
    if (key === 'targets') {
      const f = Object.entries(sh.cells).filter(([, c]) => c.formula).map(([ref]) => ref);
      ok(!f.length && !t.columns.some(c => c.formula), 'Target Companies has no formulas' + (f.length ? ` (cells ${f.slice(0, 8).join(', ')}${f.length > 8 ? '...' : ''})` : ''));
      ok(!sh.merged.length, 'Target Companies has no merged cells' + (sh.merged.length ? ` (${sh.merged.slice(0, 8).join(', ')})` : ''));
    }
    // drop-downs on the columns the agent writes: the validation on the first data row, the table's last row and row 2000
    // (where the formatting reaches) must list every value
    const tr = parseRef(t.ref);
    for (const [col, vals] of Object.entries(values[key] || {})) {
      const i = have.indexOf(col);
      if (i < 0) continue;
      const c = tr.c1 + i;
      const rows = [...new Set([tr.r1 + 1, Math.max(tr.r1 + 1, tr.r2), 2000])];
      const dvAt = row => sh.dvs.find(d => d.sqref.split(/\s+/).some(s => { const q = parseRef(s); return q && c >= q.c1 && c <= q.c2 && row >= q.r1 && row <= q.r2; }));
      if (!dvAt(rows[0])) { console.log(`NOTE ${spec.sheet} ${col}: no drop-down (the agent writes ${vals.join(', ')})`); continue; }
      const bad = [];
      for (const row of rows) {
        const dv = dvAt(row);
        if (!dv) { if (row !== 2000) bad.push(`row ${row}: no drop-down`); continue; }   // the template's lists end at its last row
        const items = listItems(wb, t.sheet, dv.formula);
        if (!items) { bad.push(`row ${row}: list could not be read (${dv.formula})`); continue; }
        const lower = new Set(items.map(x => x.toLowerCase()));
        const miss = vals.filter(v => !lower.has(String(v).toLowerCase()));
        if (miss.length) bad.push(`row ${row}: missing ${miss.join(', ')}`);
      }
      ok(!bad.length, `${spec.sheet} ${col}: drop-down has every value the agent writes (rows ${rows.join(', ')})` + (bad.length ? ` (${[...new Set(bad)].join('; ')}; ranges: ${sh.dvs.filter(d => d.sqref.split(/\s+/).some(x => { const q = parseRef(x); return q && c >= q.c1 && c <= q.c2; })).map(d => d.sqref + ' = ' + d.formula).join(' | ').slice(0, 300)})` : ''));
    }
  }
  // LinkedIn Queue (14 Nov 2026): each link is its own HYPERLINK on its own row; Excel does not open links inside a spill
  const q = wb.sheets['LinkedIn Queue'];
  if (q) {
    const f = ref => String((q.cells[ref] || {}).fx || '');
    const spilled = ['A4', 'J4', 'P4', 'T4', 'AC4', 'AI4'].filter(r => /HYPERLINK\(/i.test(f(r)));
    ok(!spilled.length && /HYPERLINK\(X4,/.test(f('E4')) && /HYPERLINK\(Y103,/.test(f('F103')) && /HYPERLINK\(AE4,/.test(f('L4')) && /HYPERLINK\(AK4,/.test(f('R4')),
      'LinkedIn Queue: every Profile, Job and alumni link is its own HYPERLINK per row (rows 4-103), none inside a spill' + (spilled.length ? ` (spills with links: ${spilled.join(', ')})` : ''));
    // score-v23: Find contact (AM:AQ): open Tier A rows with no contact, one people-search HYPERLINK per row over the hidden AS:AW spill
    ok(/HYPERLINK\(AW4,/.test(f('AQ4')) && /HYPERLINK\(AW103,/.test(f('AQ103')) && /linkedin\.com\/search\/results\/people/.test(f('AS4')) && !/HYPERLINK\(/i.test(f('AS4')),
      'LinkedIn Queue: Find contact (AM:AQ) lists open Tier A rows with no contact, one people-search link per row');
  }
  return fails;
}

// ---------- Graph through a temporary n8n workflow ----------
function graphFiles(itemIds, credId) {
  const WF = 'tmpCheckWorkbook1';
  const nodes = [{ id: 's', name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} }];
  const connections = {};
  let prev = 'Start';
  itemIds.forEach((id, i) => {
    const name = 'Item ' + i;
    nodes.push({ id: 'n' + i, name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [200 * (i + 1), 0], executeOnce: true,
      alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'GET',
        url: `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(id)}`,
        authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftExcelOAuth2Api', options: {} },
      credentials: { microsoftExcelOAuth2Api: { id: credId, name: 'Microsoft Excel' } } });
    connections[prev] = { main: [[{ node: name, type: 'main', index: 0 }]] };
    prev = name;
  });
  const rd = runTemp({ id: WF, name: 'TEMP check workbook (read-only, safe to delete)', active: false, settings: {}, nodes, connections });   // deleted afterwards
  return itemIds.map((id, i) => { const r = (rd.runData['Item ' + i] || [])[0]; const it = r && r.data && r.data.main[0][0]; return it ? it.json : { error: 'no reply' }; });
}

async function main() {
  const args = process.argv.slice(2);
  const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  let fails = 0;
  if (opt('--file')) {
    const p = opt('--file');
    fails += check(p, readWorkbook(fs.readFileSync(p)), { name: path.basename(p) });
  } else {
    const priv = f => path.join(ROOT, 'private', f);
    const ids = opt('--workbook') ? { workbook: opt('--workbook') } : (() => { const j = JSON.parse(fs.readFileSync(priv('workbook_ids.json'), 'utf8')); return { 'your workbook': j.agent, 'TEST workbook': j.test }; })();
    const cred = opt('--credential') || (fs.existsSync(priv('credentials.json')) ? (JSON.parse(fs.readFileSync(priv('credentials.json'), 'utf8')).microsoft || {}).id : null);
    if (!cred) { console.error('Give --credential <the id of your n8n Microsoft Excel credential>.'); process.exit(2); }
    const items = graphFiles(Object.values(ids), cred);
    for (const [k, item] of Object.entries(ids).map(([k], i) => [k, items[i]])) {
      const url = item['@microsoft.graph.downloadUrl'];
      if (!url) { console.log(`\n=== ${k}\nFAIL could not read the file through Graph: ${JSON.stringify(item.error || item).slice(0, 200)}`); fails++; continue; }
      const res = await fetch(url);
      if (!res.ok) { console.log(`\n=== ${k}\nFAIL download failed (${res.status})`); fails++; continue; }
      fails += check(`${k}: ${item.name}`, readWorkbook(Buffer.from(await res.arrayBuffer())), { name: item.name, mimeType: (item.file || {}).mimeType });
    }
  }
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
}
main();
