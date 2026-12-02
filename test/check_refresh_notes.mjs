// Checks the "Refresh notes" link (score-v33) outside n8n, on made-up rows, mail and notes.md: the token, the confirmations-only
// plan for the picks' rows, the READY / WAIT / SKIP verdicts, the When-line rewrite (the note text never changes), the local
// server's page, the workflow branch, and the pack task's closed-pick rule.  Usage: node test/check_refresh_notes.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseNotes, rewriteWhen, plainPage } from '../tools/refresh_notes_lib.mjs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-19T14:00:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-19', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-19'; C.dry_run = false; C.write_enabled = true; C.excel_workbook_id = 'TESTBOOK'; C.inbox = { ...C.inbox, write: true };
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const src = f => read(f).replace('//@helpers', () => read('_helpers.js')).replace('//@inbox', () => read('_inbox.js'));
// the branch's own Config is "Refresh Config": the helpers must find it when Config and Failure Config did not run
const run = async (file, nodes, cfg) => (await new AsyncFn('$', '$input', src(file))(n => { if (n === 'Refresh Config') return items([cfg]); if (!(n in nodes)) throw new Error('node not run: ' + n); return items(nodes[n]); }, items([{}]))).map(i => i.json);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const H = new Function('$', read('_helpers.js') + '\n' + read('_inbox.js') + '\nreturn { sha256, noteVerdict };')(n => { if (n === 'Config') return one(C); throw new Error('x'); });

// ---- the token (the Run link's, in a header) and the request ----
const TOKEN = 'made-up-token-for-tests';
const cfg = { ...C, run_link: { token_sha256: H.sha256(TOKEN) } };
const link = (q, tok) => ({ 'Refresh Notes Link': [{ query: q, headers: tok ? { 'x-agent-token': tok } : {} }] });
const r403 = (await run('refresh_start.js', link({ date: '2026-11-19', ids: '1,2' }), cfg))[0];
const rBad = (await run('refresh_start.js', link({ date: '2026-11-19', ids: '1' }, 'wrong'), cfg))[0];
const rDate = (await run('refresh_start.js', link({ date: '19-11-2026', ids: '1' }, TOKEN), cfg))[0];
const rOk = (await run('refresh_start.js', link({ date: '2026-11-19', ids: '1,2,x,3' }, TOKEN), cfg))[0];
ok(r403.ok === false && r403.status === 403 && rBad.status === 403 && rDate.status === 400, 'no token or a wrong token = 403, nothing read; a bad date = 400');
ok(rOk.ok && rOk.ids.join() === '1,2,3' && /receivedDateTime ge 2026-11-18T18:00:00Z/.test(decodeURIComponent(rOk.url)) && /\/me\/messages\?/.test(rOk.url), "right token: Outlook listed from the picks' day (read only), IDs cleaned");

// ---- confirmations for the picks' own rows only ----
const PH = ['ID', 'Company', 'Role', 'Applied Date', 'Status', 'Outreach Date', 'Next Action', 'Notes'];
const pipeline = { address: 'Pipeline!A1:H9', values: [PH,
  [1, 'Harbor Analytics', 'Revenue Operations Analyst', '', 'Shortlisted', '', 'APPLY TODAY (1): Apply', ''],
  [2, 'Lantern Labs', 'Data Analyst', 46343, 'Applied', '', 'APPLY TODAY (2): Apply', ''],
  [3, 'Quiet Co', 'Office Analyst', '', 'Expired', '', '', ''],
  [4, 'Willow Freight', 'Business Analyst', '', 'Shortlisted', '', 'APPLY TODAY (3): Apply', ''],
  [5, 'Other Pick Co', 'Strategy Analyst', '', 'Shortlisted', '', '', ''],
  [6, 'Moss Data', 'BI Analyst', '', 'Interview 1', '', '', ''],
  [7, 'Fern Systems', 'Ops Analyst', 46300, 'Applied', '', '', ''],
  [8, 'Pebble Works', 'GTM Analyst', '', 'Outreach Sent', '', '', '']] };
const outreach = { address: 'Outreach!A1:I2', values: [['Name', 'Company', 'Date Sent', 'Replied?', 'Reply Date', 'Linked Pipeline ID', 'Outcome', 'Notes', 'Email'],
  ['Hana Yusuf', 'Willow Freight', 46340, '', '', 4, '', '', '']] };
const targets = { address: "'Target Companies'!A1:D3", values: [['Company', 'Status', 'Notes', 'Website Domain'], ['Harbor Analytics', 'Researched', '', 'harboranalytics.example'], ['Other Pick Co', 'Researched', '', 'otherpick.example']] };
const M = (id, addr, subject, html, d = '2026-11-19T09:00:00Z') => ({ id, subject, from: { emailAddress: { name: '', address: addr } }, receivedDateTime: d, body: { contentType: 'html', content: html } });
const mails = [
  M('m1', 'no-reply@us.greenhouse-mail.io', 'Harbor Analytics: thank you for applying', '<p>We have received your application for the Revenue Operations Analyst role.</p>'),
  M('m2', 'careers@otherpick.example', 'Your application', '<p>Thank you for applying. We have received your application for the Strategy Analyst role.</p>'),
  M('m3', 'careers@harboranalytics.example', 'Update', '<p>Unfortunately, we have decided not to move forward with your application for the Revenue Operations Analyst role.</p>', '2026-11-19T08:00:00Z')];
const nodes = { 'Refresh Start': [rOk.ok ? { ...rOk, ids: ['1', '2', '3', '4'] } : rOk], 'Refresh Pipeline': [pipeline], 'Refresh Outreach': [outreach], 'Refresh Targets': [targets],
  'Refresh List': [{ value: mails.map(({ body, ...m }) => m) }], 'Refresh Mail': mails };
const cand = await run('refresh_candidates.js', nodes, cfg);
ok(cand.length >= 2 && cand.every(c => /\/me\/messages\//.test(c.url)), 'emails from an application system or a tracked domain are read in full');
const mt = (await run('refresh_match.js', nodes, cfg))[0];
const cell = a => (mt.cells.find(c => c.address === a) || {}).values;
ok(String(cell('E2')) === 'Applied' && String(cell('D2')) === '46345' && /Applied: confirmation email 2026-11-19/.test(cell('H2')),
  'a pick row with a confirmation email: Status Applied, Applied Date the email date, Notes "Applied: confirmation email <date>"');
ok(!mt.cells.some(c => c.address === 'E6' || c.address === 'D6') && !mt.cells.some(c => /Rejected/.test(String(c.values[0][0]))) && !mt.cells.some(c => c.sheet !== 'Pipeline'),
  'only the picks asked for: a confirmation for another row (ID 5) and a rejection change nothing; no Outreach sync, no park');
ok(mt.cells.every(c => c.address !== 'F5'), 'Outreach Date for a pick with a sent note is not touched (no sync on this link)');
ok(String(cell('D7')) === '46345' && /^Applied Date filled by refresh 2026-11-19: check$/.test(String(cell('H7'))) && !mt.cells.some(c => ['D8', 'H8', 'D9', 'H9'].includes(c.address)),
  'Applied Date fill: any row at Applied or later with no date gets today and "Applied Date filled by refresh <date>: check"; a typed date and an Outreach Sent row are left alone');
const v = Object.fromEntries(mt.picks.map(p => [p.id, p.when]));
ok(v[1] === 'READY (Applied)' && v[2] === 'READY (Applied)' && v[3] === 'SKIP (Expired)' && v[4] === 'WAIT (not applied yet)', 'verdicts: ' + JSON.stringify(v));
const prev = (await run('refresh_match.js', nodes, { ...cfg, inbox: { ...cfg.inbox, write: false } }))[0];
ok(!prev.cells.length && prev.picks.find(p => p.id === '1').when === 'WAIT (not applied yet)' && /preview only/.test(prev.changes[0] || ''), 'inbox.write off: nothing written, the row stays WAIT, the change is shown as a preview');
ok(H.noteVerdict('Not accepting applications') === 'SKIP (Not accepting applications)' && H.noteVerdict('Withdrawn') === 'SKIP (Withdrawn)' && H.noteVerdict('Rejected') === 'SKIP (Rejected)'
  && H.noteVerdict('Interview 1') === 'READY (Applied)' && H.noteVerdict('Outreach Sent') === 'READY (Applied)' && H.noteVerdict('') === 'WAIT (not applied yet)', 'verdicts for every closed and later status');
// a failed Status write keeps the old status on the page
const rp = (await run('refresh_reply.js', { 'Refresh Match': [mt], 'Write Refresh Cells': mt.cells.map(c => c.address === 'E2' ? { error: { message: '503' } } : { ok: 1 }) }, cfg))[0];
const page = JSON.parse(rp.page);
ok(rp.status === 200 && page.done && page.write_errors.includes('E2') && page.picks.find(p => p.id === '1').when === 'WAIT (not applied yet)', 'a Status write that failed: that pick stays WAIT and the page lists the failed cell');

// ---- notes.md: only the When lines change ----
const NOTES = `# LinkedIn notes for 19 Nov 2026

## 1. Harbor Analytics - Revenue Operations Analyst

- Contact: Rana Aziz, Head of RevOps
- Where it lives: Outreach row with Linked Pipeline ID 1
- When: send after applying
- Note (paste exactly):

Hi Rana, I applied for the Revenue Operations Analyst role. When: this line is part of the note and stays.
Muiz

## 2. Quiet Co - Office Analyst

- Where it lives: Outreach row with Linked Pipeline ID 3
- When: send after applying
- Note (paste exactly):

Hi Sami.

## No contact

- Lantern Labs (no contact)
`;
const pn = parseNotes(NOTES);
ok(pn.length === 2 && pn[0].id === '1' && pn[1].id === '3', 'entries and their Pipeline IDs read from notes.md (the "No contact" list is not an entry)');
const rw = rewriteWhen(NOTES, { 1: 'READY (Applied)', 3: 'SKIP (Expired)' });
ok(rw.md.includes('- When: READY (Applied)') && rw.md.includes('- When: SKIP (Expired)') && rw.changed.length === 2, 'When lines rewritten');
ok(rw.md.replace(/- When: [^\n]*/g, '') === NOTES.replace(/- When: [^\n]*/g, '') && rw.md.includes('When: this line is part of the note and stays.'), 'nothing else changes (the note text, even a "When:" inside it)');
ok(rewriteWhen(rw.md, { 1: 'READY (Applied)', 3: 'SKIP (Expired)' }).changed.length === 0, 'a second refresh with no news changes nothing');
ok(plainPage('2026-11-19', [{ id: '1', company: 'Harbor Analytics', role: 'RevOps', when: 'READY (Applied)' }, { id: '3', company: 'Quiet Co', when: 'SKIP (Expired)' }]).startsWith('done\n')
  && /Harbor Analytics \(RevOps\) -> READY/.test(plainPage('2026-11-19', [{ id: '1', company: 'Harbor Analytics', role: 'RevOps', when: 'READY (Applied)' }])), 'the page: "done", then company -> READY / WAIT / SKIP');

// ---- the local server: notes.md rewritten from the workflow's answer; left alone when the workflow can't be reached ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'refresh-notes-'));
fs.mkdirSync(path.join(tmp, 'apps', '2026-11-19'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'apps', '2026-11-19', 'notes.md'), NOTES);
fs.writeFileSync(path.join(tmp, 'token'), TOKEN + '\n');
process.env.REFRESH_NOTES_DIR = path.join(tmp, 'apps'); process.env.REFRESH_NOTES_TOKEN_FILE = path.join(tmp, 'token');
const { handle } = await import('../tools/refresh_notes_server.mjs');
let asked = null;
const fakeFetch = async (url, o) => { asked = { url, tok: o.headers['X-Agent-Token'] }; return { ok: true, status: 200, text: async () => JSON.stringify({ done: true, picks: [{ id: '1', company: 'Harbor Analytics', when: 'READY (Applied)' }, { id: '3', company: 'Quiet Co', when: 'SKIP (Expired)' }], changes: ['Pipeline 1 Harbor Analytics: Status Shortlisted -> Applied'] }) }; };
const [code, text] = await handle('/refresh-notes?date=2026-11-19', fakeFetch);
const after = fs.readFileSync(path.join(tmp, 'apps', '2026-11-19', 'notes.md'), 'utf8');
ok(code === 200 && text.startsWith('done') && /Harbor Analytics -> READY/.test(text) && /Quiet Co -> SKIP/.test(text) && after.includes('- When: READY (Applied)'), 'server: notes.md rewritten, the page says done with each verdict');
ok(/ids=1,3/.test(asked.url) && !asked.url.includes(TOKEN) && asked.tok === TOKEN && /127\.0\.0\.1:5678\/webhook\/refresh-notes-data/.test(asked.url), 'server: asks the local workflow for the IDs in notes.md, token in a header, never in the link');
fs.writeFileSync(path.join(tmp, 'apps', '2026-11-19', 'notes.md'), NOTES);
const [c2, t2] = await handle('/refresh-notes?date=2026-11-19', async () => { throw new Error('connect ECONNREFUSED'); });
ok(c2 === 502 && /notes\.md unchanged/.test(t2) && fs.readFileSync(path.join(tmp, 'apps', '2026-11-19', 'notes.md'), 'utf8') === NOTES, 'workflow not reachable: notes.md left as it is, the page says why');
ok((await handle('/refresh-notes?date=bad'))[0] === 400 && (await handle('/refresh-notes?date=2026-01-01'))[0] === 404, 'a bad date or a day with no notes.md: nothing done');
const SV = fs.readFileSync(new URL('../tools/refresh_notes_server.mjs', import.meta.url), 'utf8');
ok(/listen\(PORT, '127\.0\.0\.1'/.test(SV) && /\['localhost', '127\.0\.0\.1'\]\.includes\(host\)/.test(SV), 'server listens on 127.0.0.1 only and refuses another Host name');
fs.rmSync(tmp, { recursive: true, force: true });

// ---- the workflow branch ----
const wf = JSON.parse(fs.readFileSync(new URL('../workflow/job_search_agent.json', import.meta.url), 'utf8'));
const N = n => wf.nodes.find(x => x.name === n), out = n => ((wf.connections[n] || {}).main || []).map(o => (o || []).map(c => c.node));
ok(N('Refresh Notes Link') && N('Refresh Notes Link').parameters.path === 'refresh-notes-data' && N('Refresh Notes Link').parameters.httpMethod === 'GET', 'webhook /webhook/refresh-notes-data (GET)');
ok(out('Refresh Notes Link')[0].join() === 'Refresh Config' && !out('Refresh Config')[0].includes('n8n API: Running Runs') && out('Refresh OK?')[1].join() === 'Refresh Reply', 'its own Config copy; never starts a run; a refused request is answered at once');
ok(!wf.nodes.filter(n => /^Refresh|Write Refresh/.test(n.name)).some(n => /sendMail|\/send\b/i.test(JSON.stringify(n.parameters))), 'the branch sends nothing');
ok(/Refresh Config/.test(read('_helpers.js').split('\n')[1]), 'helpers find the Refresh Config copy');

// ---- prompt 2 and the pack task (private files, checked when present) ----
const P2 = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'private', 'Applications', 'chrome_prompts.md');
if (fs.existsSync(P2)) ok(fs.readFileSync(P2, 'utf8').includes('http://localhost:5681/refresh-notes?date=<date>'), 'prompt 2 calls the refresh link on port 5681');
const PACK = path.join(os.homedir(), '.claude', 'scheduled-tasks', 'job-agent-application-packs', 'SKILL.md');
if (fs.existsSync(PACK)) { const s = fs.readFileSync(PACK, 'utf8'); ok(/WAIT \(not applied yet\)/.test(s) && /SKIP \(<status>\)/.test(s) && /leave out/i.test(s), 'pack task: closed picks left out, new entries WAIT (or SKIP)'); }

console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
