// Checks Outlook drafts (Batch E4, apply-v1), outside n8n, on made-up rows: which Outreach rows get a draft, the request
// (a draft in the Drafts folder, never a send), preview mode, the Notes line after Outlook answers, and the cap.
// Usage: node test/check_outlook_drafts.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-18T03:00:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-18', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-18'; C.dry_run = false; C.write_enabled = true; C.run_id = 'test';
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const src = f => read(f).replace('//@helpers', read('_helpers.js')).replace('//@inbox', read('_inbox.js'));
const run = async (file, nodes, input, cfg) => (await new AsyncFn('$', '$input', src(file))(n => { if (n === 'Config') return items([cfg]); if (!(n in nodes)) throw new Error('node not run: ' + n); return items(nodes[n]); }, items(input))).map(i => i.json);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const H = ['Name', 'Company', 'Channel', 'Date Sent', 'Notes', 'Email', 'Email Status', 'Email / InMail (draft)', 'Linked Pipeline ID'];
const D = 'Subject: Analyst role\n\nHi Ana,\n\nA short note.\n\nMuiz';
const table = { address: 'Outreach!A1:I11', values: [H,
  ['Ana Diaz', 'Co A', 'Email', '', '', 'ana@coa.example', 'valid (2026-11-15)', D, 1],
  ['Ben Ode', 'Co B', 'Email', 46340, '', 'ben@cob.example', 'valid', D, 2],
  ['Cy Lo', 'Co C', 'Email', '', '', 'cy@coc.example', 'accept_all', D, 3],
  ['Di Ma', 'Co D', 'LinkedIn', '', '', 'di@cod.example', 'valid', 'Hi Di, an InMail', 4],
  ['Ed Fu', 'Co E', 'Email', '', 'note\nIn Outlook drafts 2026-11-17', 'ed@coe.example', 'valid', D, 5],
  ['Flo Ng', 'Co F', 'Email', '', '', 'not-an-email', 'valid', D, 6],
  ['Gus Ho', 'Co G', 'Email', '', 'my note', 'gus@cog.example', 'valid', D.replace('Ana', 'Gus'), 7],
  ['Hal Ry', 'Co H', 'Email', '', '', 'hal@coh.example', 'valid', D, 8], ['Ivy Qu', 'Co I', 'Email', '', '', 'ivy@coi.example', 'valid', D, 9],
  ['Jo Ek', 'Co J', 'Email', '', '', 'jo@coj.example', 'valid', D, '']] };
const pipe = { address: 'Pipeline!A1:B10', values: [['ID', 'Status'], [1, 'Shortlisted'], [2, 'Applied'], [3, 'Shortlisted'], [4, 'Shortlisted'], [5, 'Shortlisted'], [6, 'Shortlisted'],
  [7, 'Applied'], [8, 'Expired'], [9, 'Withdrawn']] };
const NODES = { 'Drafts Outreach': [table], 'Drafts Pipeline': [pipe] };
const cfgW = { ...C, outlook_drafts: { ...C.outlook_drafts, write: true } };
const r = (await run('odraft_rows.js', NODES, [pipe], cfgW))[0];
ok(r.create.map(d => d.name).join() === 'Ana Diaz,Gus Ho', 'drafts only for Channel Email, Email Status valid, a real address, an email draft, no Date Sent, not already in Drafts, Pipeline Shortlisted or Applied (not Expired, Withdrawn or no row) (' + r.create.map(d => d.name) + ')');
const a = r.create[0];
ok(/\/me\/messages$/.test(a.url) && !/send/i.test(a.url) && a.request.subject === 'Analyst role' && a.request.body.content === 'Hi Ana,\n\nA short note.\n\nMuiz'
  && a.request.toRecipients.length === 1 && a.request.toRecipients[0].emailAddress.address === 'ana@coa.example' && !a.request.ccRecipients && !a.request.bccRecipients,
  'the request makes a draft (POST /me/messages, never send): one recipient, the subject and body from the draft cell');
{ const wf = JSON.parse(fs.readFileSync(new URL('../workflow/job_search_agent.json', import.meta.url), 'utf8'));
  const n = wf.nodes.find(x => x.name === 'Create Outlook Draft');
  ok(n && n.parameters.method === 'POST' && n.parameters.url === '={{ $json.url }}' && !n.retryOnFail && wf.nodes.every(x => !/\/send\b|sendMail/i.test(String((x.parameters || {}).url || '')) && !/\/send[`'"]|sendMail\(/.test(String((x.parameters || {}).jsCode || ''))),
    'workflow: Create Outlook Draft posts the planned URL, no retry (a retry could make a second draft); no node calls send');
  const senders = wf.nodes.filter(x => /sendMail|\/send\b/.test(String((x.parameters || {}).jsCode || '').replace(/\/\\\/send\/i/g, '')) || /sendMail|\/send\b/.test(String((x.parameters || {}).url || ''))).map(x => x.name);
  ok(senders.join() === 'Summary Guard', 'the only node that builds a send request is Summary Guard (the morning summary, behind its hard check): ' + senders.join()); }
const prev = (await run('odraft_rows.js', NODES, [pipe], { ...C, outlook_drafts: { ...C.outlook_drafts, write: false } }))[0];
const prevCfg = { ...C, outlook_drafts: { ...C.outlook_drafts, write: false } };
ok(prevCfg.outlook_drafts.write === false && prev.create.length === 0 && prev.preview.drafts.length === 2 && prev.preview.write === false, 'preview (write false): nothing created; the two drafts listed');
const capped = (await run('odraft_rows.js', NODES, [pipe], { ...cfgW, outlook_drafts: { ...cfgW.outlook_drafts, max_per_run: 1 } }))[0];
ok(capped.create.length === 1, 'at most max_per_run drafts a run');
const done = await run('odraft_done.js', { 'Outlook Draft Items': r.create }, [{ id: 'x1', isDraft: true }, { error: 'failed' }], cfgW);
ok(done.length === 1 && done[0].address === 'E2' && done[0].values[0][0] === 'In Outlook drafts 2026-11-18', 'Notes line only for the draft Outlook made; a failed one waits for the next run');
console.log(fails ? `FAILED: ${fails}` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
