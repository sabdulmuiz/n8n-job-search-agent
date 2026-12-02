// Checks the 2 Dec 2026 evening request outside n8n, on made-up companies: a stopped run's Runs row and guard log line (A1),
// the failure email's single retry (A4), Market focus (B: helpers, light-run rule, Intake), the Daily applications target (C2),
// freshness bands (C9), the research queue order and backlog counts (E), the top-up rounds (C3, a short day), the evening
// backlog run (G) and the Groq company reserve (C1). Usage: node test/check_fix_1202.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-03T02:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const many = a => ({ first: () => ({ json: a[0] || {} }), all: () => a.map(j => ({ json: j })) });
const $now = { toFormat: () => '2026-12-03', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.today = '2026-12-03'; C.started_ms = NOW;
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const XL = d => Math.round((Date.parse(d + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 864e5);
const dollar = nodes => n => { if (n === 'Config') return one(C); if (n in nodes) return many(nodes[n]); throw new Error('node not run: ' + n); };
const H = nodes => new Function('$', read('_helpers.js') + '\nreturn { focusOf, inFocus, runFocus, targetOf, appsTarget, backlogRun, lightReason, freshBand, daysAgoOf, pickMark, pickIsFinal, pickIsProv, pickRe };')(dollar(nodes));
const node = (f, nodes, input = [{}]) => new Function('$input', '$', 'Buffer', read(f).replace('//@helpers', () => read('_helpers.js')).replace('//@sources', () => read('_sources.js')))(many(input), dollar(nodes), Buffer).map(i => i.json);

// ---- config ----
ok(C.caps.daily_company_cap === 20 && C.daily_picks.target === 15 && C.daily_picks.tailor_top_n === 10 && C.daily_picks.company_limit.max === 2 && C.daily_picks.company_limit.days === 30,
  'C1/C2/C9: cap 20, target 15, tailor_top_n 10, company limit 2 in 30 days');
ok(C.llm.daily_budget.company_reserve === 30000 && C.backlog_run.until === '2026-12-09', 'C1: company reserve 30K under stop_scoring_at; G: backlog runs until 9 Dec');

// ---- B: focus helpers ----
const h0 = H({});
ok(h0.focusOf('All markets') === '' && h0.focusOf('') === '' && h0.focusOf('UK') === 'UK' && h0.focusOf('united arab emirates') === 'UAE' && h0.focusOf('KSA') === 'Saudi Arabia' && h0.focusOf('Mars') === '',
  'focusOf: blank, All markets and unknown values = all markets; UK, UAE, KSA read');
const hUK = H({ 'Control Done': [{ market_focus: 'UK', apps_target: 20, trigger: 'button' }] });
ok(hUK.runFocus() === 'UK' && hUK.inFocus('UK') && !hUK.inFocus('UAE') && h0.inFocus('UAE'), 'inFocus: a UK run takes UK only; no focus takes every market');
ok(hUK.appsTarget() === 20 && h0.appsTarget() === 15 && H({ 'Control Done': [{ apps_target: 99 }] }).appsTarget() === 15 && h0.targetOf('0') === 0, 'Daily applications target: 1-30 from the control box, else 15');
ok(H({ 'Control Done': [{ trigger: 'backlog' }] }).backlogRun() && !hUK.backlogRun(), 'backlogRun: only the kind=backlog link');
const nowXl = XL('2026-12-03') + 0.45;
const runs = [{ run_id: 'r1', mode: 'live', date: XL('2026-12-03') + 0.32, runtime_sec: 3600, market_focus: 'UAE' }];
ok(!h0.lightReason(runs, nowXl, 6, 'UK') && !!h0.lightReason(runs, nowXl, 6, 'UAE') && !h0.lightReason(runs, nowXl, 6, ''), 'light run: only after a full run with the same focus');
const td = XL('2026-12-03'), fb = n => h0.freshBand({ posted: td - n }, td);
ok(fb(1) === 0 && fb(2) === 0 && fb(3) === 1 && fb(4) === 1 && fb(6) === 2 && h0.daysAgoOf({ posted: td - 5 }, td) === 5, 'freshness bands: 0-48h, 3-4 days, 5-7 days');
const pv = h0.pickMark(3, 'Apply on site', true), fn = h0.pickMark(3, 'Apply on site', false);
ok(/^PICK \(3\): Apply on site/.test(pv) && /^APPLY TODAY \(3\)/.test(fn) && h0.pickIsProv(pv) && !h0.pickIsFinal(pv) && h0.pickIsFinal(fn), 'marks: PICK (n) provisional, APPLY TODAY (n) final');

// ---- A1: stopped run ----
const guardOut = { trigger: 'catchup', paused_run_row: { run_id: '2026-12-03-catchup-stopped', mode: 'stopped', note: 'runsread: Not started: the Runs table could not be read in time' } };
C.sponsor_check = { ...(C.sponsor_check || {}), files_dir: '/tmp/agentfiles' };
const sl = node('stop_log.js', { 'Control Done': [guardOut], 'Add Paused Run': [{}] });
ok(sl.length === 1 && sl[0].path === '/tmp/agentfiles/guard_log.txt' && /stopped\tcatchup\trunsread.*Runs row written\n$/.test(sl[0].line), 'A1: a stopped run appends one guard_log.txt line, Runs row written');
const sl2 = node('stop_log.js', { 'Control Done': [guardOut], 'Add Paused Run': [{ error: { message: 'timeout' } }] });
ok(/NOT written \(timeout\)/.test(sl2[0].line), 'A1: a Runs row that could not be written is said so');
ok(node('stop_log.js', { 'Control Done': [{ trigger: 'button', paused_run_row: { mode: 'paused' } }] }).length === 0, 'A1: a paused row writes no log line');
ok(/the Mac may have been asleep\). Press Run on the Dashboard/.test(read('run_guard.js')), 'A2: the runsread wording names the cause and what to do');

// ---- A4: the failure email's one retry ----
const err = { error: { message: 'getaddrinfo ENOTFOUND graph.microsoft.com' } };
ok(node('summary_retry_check.js', { 'On Error': [{ execution: {} }] }, [err]).length === 1, 'A4: failure email that errored: Sent Items is read before a retry');
ok(node('summary_retry_check.js', {}, [err]).length === 0 && node('summary_retry_check.js', { 'On Error': [{}] }, [{ id: 'sent' }]).length === 0, 'A4: never for the morning summary, never when the first try worked');
const SG = { url: 'https://graph/me/sendMail', request: { message: { subject: 'Job agent failed: run 900' } } };
const recent = new Date(Date.now() - 600000).toISOString();
ok(node('summary_retry.js', { 'Summary Guard': [SG] }, [{ value: [] }]).length === 1, 'A4: not in Sent Items: one retry');
ok(node('summary_retry.js', { 'Summary Guard': [SG] }, [{ value: [{ subject: 'Job agent failed: run 900', sentDateTime: recent }] }]).length === 0, 'A4: already in Sent Items: no retry');
ok(node('summary_retry.js', { 'Summary Guard': [SG] }, [{ error: 'x' }]).length === 0, 'A4: Sent Items unreadable: no retry');

// ---- E, B, C3, G: Intake ----
const T = (name, market, status, last, notes = '') => ({ Company: name, Market: market, Status: status, 'Last Researched': last, 'Track Fit': 'BA', Notes: notes, 'Website Domain': name.toLowerCase().replace(/\W/g, '') + '.example', 'Careers Page': 'https://' + name.toLowerCase().replace(/\W/g, '') + '.example/careers', 'Careers Platform': 'Google only' });
const targets = [
  T('Alder Works', 'UAE', 'Researched', XL('2026-11-01')),          // overdue, oldest
  T('Birch Labs', 'UK', 'To research', ''),                          // never researched, UK
  T('Cedar Point', 'UAE', 'To research', ''),                        // never researched, UAE (higher market priority)
  T('Dune Data', 'UAE', 'Researched', XL('2026-11-10')),             // overdue, newer
  T('Elm Systems', 'UK', 'Researched', XL('2026-12-01')),            // recent: not due
];
const intake = (cd, extra = {}, tgts = targets) => node('intake.js', { 'Read Target Companies': tgts, 'Read Pipeline': extra.pipeline || [], 'Control Done': [cd] }, [{}]);
const ord = out => out.filter(x => !x.sentinel).map(x => x.company);
const o1 = intake({ trigger: 'schedule' });
const st1 = (o1[0]._intake || {}).stats || {};
ok(JSON.stringify(ord(o1)) === JSON.stringify(['Cedar Point', 'Birch Labs', 'Alder Works', 'Dune Data']), 'E: never researched first (market priority), then overdue (oldest first): ' + ord(o1).join(', '));
ok(st1.backlog_never === 2 && st1.backlog_overdue === 2, `E: backlog_never 2, backlog_overdue 2 (${st1.backlog_never}, ${st1.backlog_overdue})`);
const o2 = intake({ trigger: 'schedule', market_focus: 'UK' });
const st2 = (o2[0]._intake || {}).stats || {};
ok(JSON.stringify(ord(o2)) === JSON.stringify(['Birch Labs']) && st2.backlog_never === 1 && st2.backlog_overdue === 0, 'B: focus UK researches UK targets only, backlog counted for UK: ' + ord(o2).join(', '));
// C3: a short day. Few targets due and an empty pool: top-up rounds add the next deferred companies
const big = Array.from({ length: 40 }, (_, i) => T('Grove ' + String(i).padStart(2, '0'), 'UAE', 'To research', ''));
C.caps.daily_company_cap = 4;
const o3 = intake({ trigger: 'schedule' }, {}, big);
const st3 = (o3[0]._intake || {}).stats || {};
ok(st3.topup_rounds === 2 && ord(o3).length === 4 + 2 * C.topup.companies_per_round && o3.filter(x => x.topup).length === 16, `C3 short day: 2 top-up rounds of 8 companies (${st3.topup_rounds} rounds, ${ord(o3).length} companies)`);
ok(st3.candidates_needed === 23 && st3.candidate_pool === 0, 'C3: candidates needed = target 15 x 1.5 = 23, pool 0');
const o4 = intake({ trigger: 'schedule', apps_target: 20 }, {}, big);
ok(((o4[0]._intake || {}).stats || {}).topup_rounds === 3, 'C3: target 20+: up to 3 rounds');
const o5 = intake({ trigger: 'schedule', light: 'light run: x' }, {}, big);
ok(((o5[0]._intake || {}).stats || {}).topup_rounds === 0, 'C3: no top-up on a light run');
C.caps.daily_company_cap = 20;
// G: backlog run: never-researched and overdue targets only, no top-up
const o6 = intake({ trigger: 'backlog' });
ok(JSON.stringify(ord(o6)) === JSON.stringify(['Cedar Point', 'Birch Labs', 'Alder Works', 'Dune Data']) && ((o6[0]._intake || {}).stats || {}).topup_rounds === 0, 'G: backlog run takes the backlog only, no top-up');

// ---- B/G in other nodes (source checks) ----
ok(/inFocus\(/.test(read('board_check_build.js')) && /FOCUS/.test(read('sources_plan.js')) && /focus|inFocus/.test(read('discovery_build.js')) && /inFocus/.test(read('pick_rescore_rows.js')),
  'B: board check, sources, discovery and the pick re-score read the focus');
ok(/backlogRun\(\)/.test(read('inbox_start.js')) && /backlogRun\(\)/.test(read('odraft_start.js')) && /backlogRun\(\)/.test(read('summary_build.js')), 'G: the backlog run skips inbox, Outlook drafts and the summary');
ok(/budget guard/.test(read('filter_postings.js')) && /company_reserve/.test(read('filter_postings.js')), 'C1: Filter Postings holds new companies past stop_scoring_at minus the reserve');

// ---- F2-F3: inbox (made-up companies; senders shaped like the three missed emails) ----
const IBX = new Function('$', read('_helpers.js') + '\n' + read('_inbox.js') + '\nreturn { ibTable, inboxContext, inboxCandidate, inboxMatch, inboxPlan, inboxType };')(dollar({}));
const PH = ['ID', 'Company', 'Role', 'Applied Date', 'Status', 'Outreach Date', 'Next Action', 'Notes'];
const pipe = IBX.ibTable({ address: 'Pipeline!A1:H4', values: [PH,
  [119, 'Frogline', 'Deal Desk Specialist', 46350, 'Applied', '', '', ''],
  [155, 'Tellwise', 'GTM Engineer', 46351, 'Outreach Sent', 46352, '', ''],
  [142, 'Linkwell Data', 'Junior Data Insights Analyst', 46351, 'Outreach Sent', 46352, '', '']] });
const outr = IBX.ibTable({ address: 'Outreach!A1:C1', values: [['Name', 'Company', 'Email']] });
const targ = IBX.ibTable({ address: 'Target Companies!A1:D4', values: [['Company', 'Website Domain', 'Status', 'Notes'], ['Frogline', '', 'Researched', ''], ['Tellwise', 'tellwise.example', 'Researched', ''], ['Linkwell Data', '', 'Researched', '']] });
const ctx = IBX.inboxContext(pipe, outr, targ);
const msg = (from, name, subject, body, date = '2026-12-02T08:00:00Z') => ({ id: 'm' + subject.length, from: { emailAddress: { address: from, name } }, subject, receivedDateTime: date, body: { content: body } });
const mFrog = msg('no-reply@frogline.com', 'no-reply', 'Thank you from Frogline!', 'Unfortunately, at this moment in time we don\'t have any relevant opportunities that fit your profile for the Deal Desk Specialist role.');
const mTell = msg('sam.jobs@recruitee-mail.com', 'Sam R', 'Update application for GTM Engineer - Tellwise', 'Thank you for applying. After careful review we have decided not to move forward with your application.', '2026-11-30T09:15:00Z');
const mLink = msg('jobs-noreply@linkedin.com', 'LinkedIn', 'Your application to Junior Data Insights Analyst at Linkwell Data', 'Thank you for your interest. Unfortunately we will not be moving forward with your application.', '2026-11-30T16:00:00Z');
ok(IBX.inboxCandidate(mFrog, ctx) === 'company' && IBX.inboxCandidate(mTell, ctx) === 'ats' && IBX.inboxCandidate(mLink, ctx) === 'li_update',
  'F: all three are read: a company with no Website Domain by its name in the sender domain, an ATS "-mail" domain, a LinkedIn application update');
ok(IBX.inboxCandidate(msg('jobs-noreply@linkedin.com', 'LinkedIn', 'New jobs for Data Analyst in Dubai', 'x'), ctx) === '', 'F: other LinkedIn job mail is still skipped');
ok(IBX.inboxCandidate(msg('hello@frogpond.com', 'x', 'Hi', 'x'), ctx) === '', 'F: a sender domain that only shares letters with a company is not read');
const ms = [mFrog, mTell, mLink].map(m => IBX.inboxMatch(m, ctx));
ok(ms.every(m => m.type === 'rejection' && !m.why) && ms.map(m => m.pid).join(',') === '119,155,142', 'F2/F3: each is a rejection matched to its row (Applied, Outreach Sent, Outreach Sent): ' + ms.map(m => m.pid + ' ' + (m.why || m.type)).join('; '));
const plan = IBX.inboxPlan(ms, pipe, outr, targ, '2026-12-02', {});
const st = [...(plan.cells || plan.writes || [])];
const txt = JSON.stringify(plan);
ok(/Pipeline 155 Tellwise \(GTM Engineer\): Status Outreach Sent -> Rejected/.test(txt) && /Pipeline 142 Linkwell Data[^"]*Outreach Sent -> Rejected/.test(txt) && /Pipeline 119 Frogline[^"]*Applied -> Rejected/.test(txt),
  'F2: rows at Outreach Sent are open applications and become Rejected');
for (const [t, want] of [["We will not be proceeding with your application.", 'rejection'], ["We have no relevant opportunities at present.", 'rejection'], ["Your application was not progressed.", 'rejection'],
  ["We have decided to pursue other applicants.", 'rejection'], ["We are not able to move forward at this time.", 'rejection'], ["We received your application and will review it with other candidates.", 'confirmation'],
  ["Thank you for applying, we will move forward to the next stage soon.", 'confirmation']])
  ok(IBX.inboxType(t) === want, `F3: "${t}" -> ${want} (${IBX.inboxType(t)})`);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
