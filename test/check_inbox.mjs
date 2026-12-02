// Checks inbox tracking and the Outreach sync (Batch E3, apply-v1), outside n8n, on made-up mail and rows: which messages
// are read, how each is sorted and matched, the cell changes (forward only, closed rows untouched, a rejection parks the
// company for 90 days, an Outreach reply), the 90-day unpark, and preview mode.  Usage: node test/check_inbox.mjs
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
const run = async (file, nodes, cfg) => (await new AsyncFn('$', '$input', src(file))(n => { if (n === 'Config') return items([cfg]); if (!(n in nodes)) throw new Error('node not run: ' + n); return items(nodes[n]); }, items([{}]))).map(i => i.json);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

const PH = ['ID', 'Company', 'Role', 'Applied Date', 'Status', 'Outreach Date', 'Next Action', 'Notes'];
const pipeline = { address: 'Pipeline!A1:H7', values: [PH,
  [1, 'Harbor Analytics', 'Revenue Operations Analyst', '', 'Shortlisted', '', 'APPLY TODAY (1): Apply', ''],
  [2, 'Harbor Analytics', 'Business Analyst', '', 'Shortlisted', '', '', ''],
  [3, 'Lantern Labs', 'Data Analyst', 46336, 'Applied', '', '', 'old'],
  [4, 'Quiet Co', 'Office Analyst', '', 'Ghosted', '', '', ''],
  [5, 'Recent Co', 'Data Analyst', '', 'Shortlisted', '', '', ''],
  [6, 'Booked Co', 'Strategy Analyst', 46330, 'Applied', '', '', '']] };
const OH = ['Name', 'Company', 'Date Sent', 'Replied?', 'Reply Date', 'Linked Pipeline ID', 'Outcome', 'Notes', 'Email'];
const outreach = { address: 'Outreach!A1:I5', values: [OH,
  ['Sami Noor', 'Quiet Co', 46332, '', '', 4, '', '', 'sami.noor@quiet.example'],
  ['Hana Yusuf', 'Recent Co', 46339, '', '', 5, '', '', ''],
  ['Rae Kim', 'Recent Co', 46337, 'Yes', 46338, 5, 'Positive reply', '', ''],
  ['Bo Chan', 'Booked Co', 46333, 'Yes', 46334, 6, 'Call booked', '', '']] };
const TH = ['Company', 'Status', 'Notes', 'Website Domain'];
const targets = { address: "'Target Companies'!A1:D4", values: [TH, ['Lantern Labs', 'Researched', '', 'lanternlabs.example'], ['Harbor Analytics', 'Researched', '', 'harboranalytics.example'],
  ['Old Park Co', 'Parked', 'Parked by agent after rejection (Analyst, 2026-08-01); back to To research on 2026-10-30', 'oldpark.example']] };
const M = (id, addr, subject, html, name = '') => ({ id, subject, from: { emailAddress: { name, address: addr } }, receivedDateTime: '2026-11-17T10:00:00Z', body: { contentType: 'html', content: html } });
const mails = [
  M('m1', 'no-reply@us.greenhouse-mail.io', 'Harbor Analytics: thank you for applying', '<p>We have received your application for the Revenue Operations Analyst role.</p>'),
  M('m2', 'no-reply@us.greenhouse-mail.io', 'Harbor Analytics - application update', '<p>Thank you for applying.</p>'),
  M('m3', 'careers@lanternlabs.example', 'Your application', '<p>Unfortunately, we have decided not to move forward.</p>'),
  M('m4', 'Sami.Noor@quiet.example', 'Re: hello', '<p>Happy to chat.</p>'),
  M('m5', 'friend@mail.example', 'Dinner', '<p>Unfortunately late</p>'),
  M('m6', 'jobalerts-noreply@linkedin.com', 'Jobs', '<p>Harbor Analytics</p>'),
  M('m7', 'no-reply@ashbyhq.com', 'Interview invitation', '<p>We would like to invite you to interview for the Business Analyst role at Harbor Analytics.</p>'),
  M('m8', 'no-reply@ashbyhq.com', 'Offer', '<p>We are delighted to offer you the Data Analyst role at Lantern Labs.</p>')];
const nodes = { 'Inbox Pipeline': [pipeline], 'Inbox Outreach': [outreach], 'Inbox Targets': [targets], 'Inbox List': [{ value: mails.map(({ body, ...m }) => m) }] };

// ---- which messages are read ----
const cand = await run('inbox_candidates.js', nodes, C);
ok(cand.map(c => decodeURIComponent(c.url).match(/messages\/([^?]+)/)[1]).join() === 'm1,m2,m3,m4,m7,m8', 'read in full: application systems, a tracked domain, an Outreach contact; not a friend or a job alert (' + cand.map(c => c.kind) + ')');

// ---- matching and the planned changes (write on) ----
const cfgW = { ...C, inbox: { ...C.inbox, write: true } };
const res = (await run('inbox_match.js', { ...nodes, 'Inbox Mail': mails.filter(m => !['m5', 'm6'].includes(m.id)), 'Inbox Candidates': [{ listed: 8 }] }, cfgW))[0];
const S = res.summary, cell = a => (res.cells.find(c => c.address === a) || {}).values;
ok(S.matched.map(m => m.type + ':' + (m.pipeline_id || m.company)).join() === 'confirmation:1,rejection:3,reply:4,interview:2,offer:3', 'sorted and matched: ' + S.matched.map(m => m.type + ':' + (m.pipeline_id || m.company)));
ok(S.not_matched.length === 1 && /2 open roles at Harbor Analytics/.test(S.not_matched[0].why), 'an email that names no role at a company with two open roles changes nothing (not matched)');
ok(String(cell('D2')) === '46343' && String(cell('E2')) === 'Applied' && /Inbox 2026-11-17: confirmation, set by agent/.test(cell('H2')), 'confirmation: Applied Date (email date), Status Applied, Notes line');
ok(String(cell('E4')) === 'Rejected' && String(cell('G4')) === 'Rejection email 2026-11-17' && /^old\nInbox 2026-11-17: rejection/.test(cell('H4')), 'rejection: Status Rejected, Next Action, Notes line kept under the old note');
ok(String(cell('B2', 'targets')) !== undefined && res.cells.some(c => c.sheet === 'Target Companies' && c.address === 'B2' && c.values[0][0] === 'Parked')
  && res.cells.some(c => c.sheet === 'Target Companies' && c.address === 'C2' && /back to To research on 2027-02-16/.test(c.values[0][0])), 'rejection parks the company for 90 days');
ok(String(cell('E3')) === 'Interview 1', 'interview invite: Interview 1 (role named)');
ok(!res.cells.some(c => c.sheet === 'Pipeline' && /^E/.test(c.address) && c.values[0][0] === 'Offer'), 'offer: listed only, never set');
ok(res.cells.some(c => c.sheet === 'Outreach' && c.address === 'D2' && c.values[0][0] === 'Yes') && res.cells.some(c => c.sheet === 'Outreach' && c.address === 'E2' && c.values[0][0] === 46343)
  && !res.cells.some(c => c.sheet === 'Pipeline' && c.address === 'E5'), 'reply from an Outreach contact: Replied? Yes and Reply Date; its Ghosted Pipeline row untouched');
ok(String(cell('F6')) === '46337' && String(cell('E6')) === 'Replied' && /Outreach: Positive reply from Rae Kim, set by agent/.test(cell('H6')), 'sync: earliest Date Sent -> Outreach Date; a reply -> Replied (forward past Outreach Sent); other outcome -> Notes line');
ok(String(cell('E7')) === 'Screening' && String(cell('F7')) === '46333', 'sync: Outcome "Call booked" -> Screening');
ok(res.cells.some(c => c.sheet === 'Target Companies' && c.address === 'B4' && c.values[0][0] === 'To research'), 'a company parked by the agent goes back to To research after its date');
ok(new Set(res.cells.map(c => c.sheet + c.address)).size === res.cells.length, 'no cell written twice');
// 18 Nov pm: closed rows keep their Status; Outreach Date is still filled, and Outreach rows get a note
ok(String(cell('F5')) === '46332' && !res.cells.some(c => c.sheet === 'Pipeline' && c.address === 'E5'), 'sync on a closed (Ghosted) row: Outreach Date filled from Date Sent, Status unchanged');
ok(res.cells.some(c => c.sheet === 'Outreach' && c.address === 'H2' && /Role Ghosted 2026-11-18/.test(c.values[0][0]) && /Inbox 2026-11-17: reply/.test(c.values[0][0])), 'a sent Outreach row with no Outcome on a closed role: Notes "Role Ghosted <date>" (Outcome left alone)');
{
  const p5 = { ...pipeline, values: [...pipeline.values, [8, 'Gone Co', 'Analyst', '', 'Expired', '', '', '']] };
  const o5 = { ...outreach, values: [...outreach.values, ['Ivo Lind', 'Gone Co', '', '', '', 8, '', 'Draft for Analyst', ''], ['Uma Ray', 'Gone Co', '', '', '', 8, '', 'Not sending (posting closed)', '']] };
  const r5 = (await run('inbox_match.js', { ...nodes, 'Inbox Pipeline': [p5], 'Inbox Outreach': [o5], 'Inbox Mail': [], 'Inbox Candidates': [{ listed: 0 }] }, cfgW))[0];
  const h = a => (r5.cells.find(c => c.sheet === 'Outreach' && c.address === a) || {}).values;
  ok(h('H6') && /^Draft for Analyst\nNot sending \(role Expired 2026-11-18\)$/.test(h('H6')[0][0]) && !h('H7'), 'an unsent Outreach row on a closed role: "Not sending (role Expired <date>)"; a row already saying Not sending is left alone');
}

// ---- forward only, repeats ----
{
  const p2 = { ...pipeline, values: pipeline.values.map((r, i) => i === 1 ? [1, 'Harbor Analytics', 'Revenue Operations Analyst', 46340, 'Interview 1', '', '', 'Inbox 2026-11-17: confirmation, set by agent'] : r) };
  const r2 = (await run('inbox_match.js', { ...nodes, 'Inbox Pipeline': [p2], 'Inbox Mail': [mails[0]], 'Inbox Candidates': [{ listed: 1 }] }, cfgW))[0];
  ok(!r2.cells.some(c => c.sheet === 'Pipeline' && ['D2', 'E2', 'H2'].includes(c.address)), 'a confirmation on a row already at Interview 1: no step back, no second Notes line, Applied Date kept');
}
// ---- a short company name counts only written exactly ----
{
  const p4 = { ...pipeline, values: [...pipeline.values, [7, 'Per', 'Analyst', '', 'Shortlisted', '', '', '']] };
  const m = M('m9', 'noreply@candidates.workablemail.com', 'Sales Executive - Lantern Labs', '<p>Thanks for applying. As per our process, unfortunately we will not be progressing.</p>');
  const r4 = (await run('inbox_match.js', { ...nodes, 'Inbox Pipeline': [p4], 'Inbox Mail': [m], 'Inbox Candidates': [{ listed: 1 }] }, cfgW))[0];
  ok(r4.summary.matched.length === 1 && r4.summary.matched[0].company === 'Lantern Labs', '"as per our process" does not name the company Per');
}
// ---- 19 Nov 2026: LinkedIn Easy Apply confirmation, and Applied Date filled for a row you set to Applied ----
{
  const p6 = { ...pipeline, values: [...pipeline.values, [8, 'Sokin Pay', 'Data Analyst', '', 'Shortlisted', '', '', ''], [9, 'Hand Co', 'Analyst', '', 'Applied', '', '', ''], [10, 'Typed Co', 'Analyst', 46300, 'Interview 1', '', '', ''], [11, 'Sent Only Co', 'Analyst', '', 'Outreach Sent', '', '', '']] };
  const ea = M('m10', 'jobs-noreply@linkedin.com', 'Alex , your application was sent to Sokin Pay', '<p>Your application was sent to Sokin Pay. Jobs you may like: Harbor Analytics, Lantern Labs</p>');
  const c6 = await run('inbox_candidates.js', { ...nodes, 'Inbox Pipeline': [p6], 'Inbox List': [{ value: [ea, M('m11', 'jobs-noreply@linkedin.com', 'New jobs for you', '<p>x</p>')].map(({ body, ...m }) => m) }] }, C);
  ok(c6.length === 1 && c6[0].kind === 'easy_apply', 'an Easy Apply confirmation from jobs-noreply@linkedin.com is read; other LinkedIn job mail is not');
  const r6 = (await run('inbox_match.js', { ...nodes, 'Inbox Pipeline': [p6], 'Inbox Mail': [ea], 'Inbox Candidates': [{ listed: 1 }] }, cfgW))[0];
  const c = a => (r6.cells.find(x => x.sheet === 'Pipeline' && x.address === a) || {}).values;
  ok(r6.summary.matched.length === 1 && r6.summary.matched[0].pipeline_id === '8' && String(c('D8')) === '46343' && String(c('E8')) === 'Applied', 'Easy Apply: the subject\'s company (not the jobs listed in the body) gets Applied Date and Applied');
  ok(String(c('D9')) === String(46344) && /Applied Date filled by agent 2026-11-18: check/.test(c('H9')), 'a row you set to Applied with no date: Applied Date filled (today on a non-morning run) with a check note');
  ok(!c('D10') && !c('D11') && !c('D3'), 'a date you typed is kept; Outreach Sent and Shortlisted rows get no Applied Date');
  const r7 = (await run('inbox_match.js', { ...nodes, 'Inbox Pipeline': [p6], 'Inbox Mail': [], 'Inbox Candidates': [{ listed: 0 }], 'Read Runs': [{ date: 46343.3 }, { date: 46344.3 }, { date: 46340 }] }, { ...cfgW, trigger: 'catchup' }))[0];
  ok(String((r7.cells.find(x => x.address === 'D9') || {}).values) === '46343', 'on a morning run the filled date is the previous run\'s day');
}
// ---- preview ----
{
  const r3 = (await run('inbox_match.js', { ...nodes, 'Inbox Mail': mails, 'Inbox Candidates': [{ listed: 8 }] }, { ...C, inbox: { ...C.inbox, write: false } }))[0];
  ok(C.inbox.write === true && r3.cells.length === 0 && r3.summary.cells.length > 5 && r3.summary.write === false, 'inbox.write is on (18 Nov); with it off (preview) nothing is written and the plan is in the summary');
}
console.log(fails ? `FAILED: ${fails}` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
