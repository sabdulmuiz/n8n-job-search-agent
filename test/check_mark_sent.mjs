// Checks the "Mark sent" link (score-v33, Muiz 19 Nov 19:17) outside n8n, on made-up rows: the token, Date Sent only when empty
// (a typed date is kept), the contact named in notes.md first, unknown IDs listed, the Outreach sync for those rows only, the
// local server's page, the workflow branch and Prompt 2's link.  Usage: node test/check_mark_sent.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseNotes, markPage } from '../tools/refresh_notes_lib.mjs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-19T14:00:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-19', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-19'; C.dry_run = false; C.write_enabled = true; C.excel_workbook_id = 'TESTBOOK'; C.inbox = { ...C.inbox, write: true };
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const src = f => read(f).replace('//@helpers', () => read('_helpers.js')).replace('//@inbox', () => read('_inbox.js'));
// the branch's own Config is "Mark Config": the helpers must find it when no other Config ran
const run = async (file, nodes, cfg) => (await new AsyncFn('$', '$input', src(file))(n => { if (n === 'Mark Config') return items([cfg]); if (!(n in nodes)) throw new Error('node not run: ' + n); return items(nodes[n]); }, items([{}]))).map(i => i.json);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const H = new Function('$', read('_helpers.js') + '\nreturn { sha256 };')(n => { if (n === 'Config') return one(C); throw new Error('x'); });

const TOKEN = 'made-up-token-for-tests';
const cfg = { ...C, run_link: { token_sha256: H.sha256(TOKEN) } };
const link = (q, tok) => ({ 'Mark Sent Link': [{ query: q, headers: tok ? { 'x-agent-token': tok } : {} }] });
const s403 = (await run('mark_start.js', link({ date: '2026-11-19', ids: '1' }), cfg))[0];
const sBad = (await run('mark_start.js', link({ date: '2026-11-19', ids: '1' }, 'wrong'), cfg))[0];
const sDate = (await run('mark_start.js', link({ date: '19/11/2026', ids: '1' }, TOKEN), cfg))[0];
ok(s403.status === 403 && sBad.status === 403 && sDate.status === 400, 'no token or a wrong token = 403, nothing read; a bad date = 400');
const S = (await run('mark_start.js', link({ date: '2026-11-19', ids: '1,2,4,99,x', names: JSON.stringify({ 4: 'Hana Yusuf' }) }, TOKEN), cfg))[0];
ok(S.ok && S.ids.join() === '1,2,4,99' && S.bad.join() === 'x' && S.names['4'] === 'Hana Yusuf', 'right token: IDs and names read, a non-number listed');

const PH = ['ID', 'Company', 'Role', 'Applied Date', 'Status', 'Outreach Date', 'Next Action', 'Notes'];
const pipeline = { address: 'Pipeline!A1:H6', values: [PH,
  [1, 'Harbor Analytics', 'Revenue Operations Analyst', 46345, 'Applied', '', '', ''],
  [2, 'Lantern Labs', 'Data Analyst', 46340, 'Applied', '', '', ''],
  [3, 'Quiet Co', 'Office Analyst', '', 'Expired', '', '', ''],
  [4, 'Willow Freight', 'Business Analyst', 46344, 'Applied', '', '', ''],
  [5, 'Other Pick Co', 'Strategy Analyst', 46344, 'Applied', '', '', '']] };
const OH = ['Name', 'Company', 'Date Sent', 'Replied?', 'Reply Date', 'Linked Pipeline ID', 'Outcome', 'Notes', 'Email', 'LinkedIn Note (draft)'];
const outreach = { address: 'Outreach!A1:J6', values: [OH,
  ['Rana Aziz', 'Harbor Analytics', '', '', '', 1, '', '', '', 'Hi Rana, I applied...'],
  ['Sami Noor', 'Lantern Labs', 46340, '', '', 2, '', '', '', 'Hi Sami...'],
  ['Hana Yusuf', 'Willow Freight', '', '', '', 4, '', '', '', 'Hi Hana...'],
  ['Omar Said', 'Willow Freight', '', '', '', 4, '', '', '', 'Hi Omar...'],
  ['Lina Park', 'Other Pick Co', 46344, '', '', 5, '', '', '', 'Hi Lina...']] };
const nodes = { 'Mark Start': [S], 'Mark Pipeline': [pipeline], 'Mark Outreach': [outreach] };
const mt = (await run('mark_match.js', nodes, cfg))[0];
const cell = a => (mt.cells.find(c => c.address === a) || {}).values;
const res = Object.fromEntries(mt.results.map(r => [r.id, r]));
ok(String(cell('C2')) === '46345' && /Sent 2026-11-19 \(marked by the Mark Sent link\)/.test(cell('H2')) && /^Date Sent 2026-11-19/.test(res[1].result), 'a sent note: Date Sent = the date given, a Notes line');
ok(String(cell('E2')) === 'Outreach Sent' && String(cell('F2')) === '46345', 'the Outreach sync moves that Pipeline row: Applied -> Outreach Sent, Outreach Date filled');
ok(!mt.cells.some(c => c.sheet === 'Outreach' && c.address === 'C3') && /already sent 2026-11-14; kept/.test(res[2].result), 'a Date Sent Muiz typed is kept and the page says so');
ok(String(cell('C4')) === '46345' && !mt.cells.some(c => c.sheet === 'Outreach' && c.address === 'C5') && res[4].name === 'Hana Yusuf', 'two Outreach rows for one ID: the contact named in notes.md is the one marked');
ok(/^unknown ID/.test(res[99].result) && /not a Pipeline ID/.test(res.x.result), 'unknown IDs are listed and change nothing');
ok(!mt.cells.some(c => c.sheet === 'Pipeline' && /6$/.test(c.address)) && !mt.cells.some(c => c.sheet === 'Pipeline' && c.address === 'D2'), 'rows not asked for are not synced; Applied Date is not touched');
const mt2 = (await run('mark_match.js', { ...nodes, 'Mark Start': [{ ...S, names: {} }] }, cfg))[0];
ok(/^unclear/.test(mt2.results.find(r => r.id === '4').result) && !mt2.cells.some(c => c.sheet === 'Outreach' && /^C[45]$/.test(c.address)), 'two open notes for one ID and no name: nothing changed, listed as unclear');
const prev = (await run('mark_match.js', nodes, { ...cfg, inbox: { ...cfg.inbox, write: false } }))[0];
ok(!prev.cells.length && /preview only/.test(prev.changes[0] || ''), 'inbox.write off: nothing written, shown as a preview');
const rp = (await run('mark_reply.js', { 'Mark Match': [mt], 'Write Mark Cells': mt.cells.map(c => ({ ok: 1 })) }, cfg))[0];
ok(rp.status === 200 && JSON.parse(rp.page).done && JSON.parse(rp.page).results.length === 5, 'the reply lists a result per ID');

// ---- the local server: /mark-sent ----
const NOTES = `# LinkedIn notes\n\n## 1. Willow Freight - Business Analyst\n\n- Contact: Hana Yusuf, Operations Lead\n- Where it lives: Outreach row with Linked Pipeline ID 4\n- When: READY (Applied)\n`;
ok(parseNotes(NOTES)[0].name === 'Hana Yusuf', 'notes.md: the contact name is read from the Contact line');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mark-sent-'));
fs.mkdirSync(path.join(tmp, 'apps', '2026-11-19'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'apps', '2026-11-19', 'notes.md'), NOTES);
fs.writeFileSync(path.join(tmp, 'token'), TOKEN + '\n');
process.env.REFRESH_NOTES_DIR = path.join(tmp, 'apps'); process.env.REFRESH_NOTES_TOKEN_FILE = path.join(tmp, 'token');
const { handle } = await import('../tools/refresh_notes_server.mjs');
let asked = null;
const fake = async (url, o) => { asked = { url, tok: o.headers['X-Agent-Token'] }; return { ok: true, status: 200, text: async () => JSON.stringify({ done: true, write: true, results: [{ id: '4', name: 'Hana Yusuf', result: 'Date Sent 2026-11-19' }, { id: '99', result: 'unknown ID: no Outreach row' }], changes: [] }) }; };
const [code, text] = await handle('/mark-sent?date=2026-11-19&ids=4,99', fake);
ok(code === 200 && text.startsWith('done') && /4 Hana Yusuf -> Date Sent 2026-11-19/.test(text) && /99 -> unknown ID/.test(text), 'server: the page says done with a result per ID');
ok(/127\.0\.0\.1:5678\/webhook\/mark-sent-data/.test(asked.url) && /ids=4%2C99/.test(asked.url) && decodeURIComponent(asked.url).includes('"4":"Hana Yusuf"') && !asked.url.includes(TOKEN) && asked.tok === TOKEN, 'server: asks the local workflow with the names from notes.md, token in a header');
const [c2, t2] = await handle('/mark-sent?date=2026-11-19&ids=4', async () => { throw new Error('ECONNREFUSED'); });
ok(c2 === 502 && /nothing marked/.test(t2) && (await handle('/mark-sent?date=2026-11-19'))[0] === 400, 'workflow not reachable: nothing marked, the page says why; no IDs = 400');
ok(markPage('2026-11-19', [{ id: '1', result: 'x' }]).startsWith('done\n'), 'the page starts with done');
fs.rmSync(tmp, { recursive: true, force: true });

// ---- the workflow branch and Prompt 2 ----
const wf = JSON.parse(fs.readFileSync(new URL('../workflow/job_search_agent.json', import.meta.url), 'utf8'));
const N = n => wf.nodes.find(x => x.name === n), out = n => ((wf.connections[n] || {}).main || []).map(o => (o || []).map(c => c.node));
ok(N('Mark Sent Link') && N('Mark Sent Link').parameters.path === 'mark-sent-data' && N('Mark Sent Link').parameters.httpMethod === 'GET', 'webhook /webhook/mark-sent-data (GET)');
ok(out('Mark Sent Link')[0].join() === 'Mark Config' && out('Mark OK?')[1].join() === 'Mark Reply', 'its own Config copy; a refused request is answered at once');
ok(!wf.nodes.filter(n => /^Mark |Write Mark/.test(n.name)).some(n => /sendMail|\/send\b/i.test(JSON.stringify(n.parameters))), 'the branch sends nothing');
ok(/Mark Config/.test(read('_helpers.js').split('\n')[1]), 'helpers find the Mark Config copy');
const P2 = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'private', 'Applications', 'chrome_prompts.md');
if (fs.existsSync(P2)) ok(fs.readFileSync(P2, 'utf8').includes('http://localhost:5681/mark-sent?date=<date>&ids='), 'prompt 2 step 5 calls the mark-sent link on port 5681');

console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
