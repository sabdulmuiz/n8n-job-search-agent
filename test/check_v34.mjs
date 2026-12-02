// Checks the 20 Nov 2026 fixes (score-v34) outside n8n: company names with a second name after a bar, a bare UK pay figure,
// residence or work-permit wording in any market you need a visa for, an on-site place outside your markets named in the
// posting's text, the inbox matching a company named without its place word, one Notes line per confirmation email, and the
// agency test for new targets. Company names are made up.
// Usage: node test/check_v34.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-20T07:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-20', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\n' + read('_inbox.js') +
  '\nreturn { salaryOf, ownNoteOf, coName, packDirName, payFmt, residenceNeeded, onsiteElsewhere, agencyWhy, inboxMatch, inboxBaseName, inboxPlan, normName };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const eq = (got, want, msg) => ok(JSON.stringify(got) === JSON.stringify(want), `${msg}: ${JSON.stringify(got)}${JSON.stringify(got) === JSON.stringify(want) ? '' : ' (want ' + JSON.stringify(want) + ')'}`);

// ---- company names ----
eq(H.coName('Fanspot | فانز سبوت'), 'Fanspot', 'second name after a bar cut');
eq(H.coName('Acme Pay'), 'Acme Pay', 'plain name kept');
eq(H.coName('| Odd'), '| Odd', 'nothing before the bar: kept');
eq(H.packDirName('Fanspot | فانز سبوت', 'Data Analyst'), 'Fanspot_DataAnalyst', 'pack folder without the second name');

// ---- pay: a bare UK figure ----
eq(H.payFmt('£250', 'UK', 'Contract role, 6 months, outside IR35').text, '£250 per day (period guessed)', 'bare £250 in a contract posting: per day');
const p2 = H.payFmt('£250', 'UK', 'A permanent analyst role in Leeds');
ok(p2.text === '' && /day rate/.test(p2.note), 'bare £250 with no contract words: Notes, not the salary');
eq(H.salaryOf('Perks: monthly Employee of the Month awards (£250 bonus), and referral bonuses of up to £1,500.'), '', 'a bonus or award figure is not the salary');
ok(H.payFmt('£250', 'UK', 'Oversee the daily management of our processes').text === '', '"daily management" is not a day rate');
eq(H.payFmt('£45,000', 'UK', 'contract').text, '£45,000 per year (period guessed)', 'a yearly UK figure is unchanged');

// ---- residence or work permit ----
const r1 = H.residenceNeeded('You must reside in the Netherlands and have valid authorisation to work.', 'Netherlands');
ok(r1 && r1.country === 'Netherlands', 'must reside in the Netherlands: held');
ok(!!H.residenceNeeded('Candidates currently based in the UAE only.', 'UAE'), 'currently based in the UAE: held');
ok(!!H.residenceNeeded('Applicants need a valid UAE residence visa.', 'UAE'), 'valid UAE residence visa: held');
ok(!!H.residenceNeeded('We are unable to offer visa sponsorship for this role.', 'Ireland'), 'no visa sponsorship (Ireland): held');
eq((H.residenceNeeded('EU citizens only, please.', 'Netherlands') || {}).country, 'EU', 'EU citizens only: held as EU');
ok(!H.residenceNeeded('The role is based in Dubai with travel across the GCC.', 'UAE'), 'based in Dubai (the job location): kept');
ok(!H.residenceNeeded('You will need a valid driving licence.', 'UAE'), 'valid driving licence: kept');
ok(!H.residenceNeeded('We are unable to offer visa sponsorship.', 'UK'), 'UK keeps its own sponsor rules');
ok(!H.residenceNeeded('We do not offer visa sponsorship.', 'Pakistan'), 'home country: not checked');
ok(!H.residenceNeeded('You must reside in the Netherlands.', 'Remote'), 'Remote: its own US check only');

// ---- on-site place in the text ----
const o1 = H.onsiteElsewhere('Full-time, on-site in Alexandria, Egypt. You will analyse ticket sales.');
ok(o1 && /Alexandria/.test(o1.place), 'on-site in Alexandria, Egypt: outside the markets');
ok(!!H.onsiteElsewhere('Location: Cairo\nAbout the role'), 'Location: Cairo: outside the markets');
ok(!H.onsiteElsewhere('On-site in Riyadh, Saudi Arabia.'), 'on-site in Riyadh: one of the markets');
ok(!H.onsiteElsewhere('Offices in Dubai and Cairo; location: Dubai or Cairo.'), 'a window naming a market too: kept');
ok(!H.onsiteElsewhere('We work with clients in Egypt and Jordan.'), 'a country named without on-site or location words: kept');

// ---- agencies are never new targets ----
ok(!!H.agencyWhy('Harnham', '', ''), 'Harnham: agency by name');
ok(!!H.agencyWhy('360 Search', '', ''), '360 Search: agency by name word');
const bro = read('build_run_output.js');
ok(/const discAdd = c => [^\n]*!agencyCo\(c\)/.test(bro), 'Build Run Output: an agency company is not added to Target Companies');
ok(/!agencyWhy\(c\.company, '', ''\)/.test(read('intake.js')), 'Intake: an agency is not added as To research');

// ---- inbox: the company named without its place word ----
const row = (o) => ({ get: k => o[k] });
const pipeRow = row({ ID: '90', Company: 'Northgate Ireland', Role: 'Sales Operations Support Executive', Status: 'Applied', Notes: '' });
const ctx = { companies: new Map([[H.normName('Northgate Ireland'), { name: 'Northgate Ireland', rows: [pipeRow] }]]), domains: new Map(), contacts: new Map() };
const msg = { id: 'm1', receivedDateTime: '2026-11-19T10:00:00Z', from: { emailAddress: { address: 'tenantgrp@myworkday.com', name: 'Workday' } },
  subject: 'Your recent Northgate Job Application for Sales Operations Support Executive', body: { content: 'Thank you for applying to Northgate. We have received your application.' } };
const mm = H.inboxMatch(msg, ctx);
eq(mm.pid, '90', 'Workday tenant sender: matched on the company the email names');
eq(H.inboxBaseName('northgate ireland'), 'northgate', 'place word cut from the end');
const ctx2 = { ...ctx, companies: new Map([...ctx.companies, ['northgate', { name: 'Northgate', rows: [row({ ID: '91', Company: 'Northgate', Role: 'Analyst', Status: 'Applied' })] }]]) };
eq(H.inboxMatch(msg, ctx2).pid, '91', 'the exact name in Pipeline wins over a name with a place');

// ---- one Notes line per confirmation email ----
const cells = { Notes: 'Applied: confirmation email 2026-11-19', Status: 'Applied', 'Applied Date': 46345 };
const pr = { get: k => ({ ID: '57', Company: 'Northgate Ireland', Role: 'Analyst', ...cells })[k] };
const tbl = rows => ({ sheet: 'Pipeline', rows, cell: (r, n) => ['Notes', 'Status', 'Applied Date', 'Next Action'].includes(n) ? n + '2' : '' });
const plan = H.inboxPlan([{ type: 'confirmation', date: '2026-11-19', company: 'Northgate Ireland', row: pr, pid: '57' }], tbl([pr]), tbl([]), tbl([]), '2026-11-20', {});
ok(!(plan.cells || plan.writes || []).some(c => c.what === 'note'), 'confirmation already logged by the refresh link: no second Notes line');

// ---- Update Holds failures are reported ----
const huf = read('holds_update_fails.js').replace('//@helpers', read('_helpers.js'));
const hufRun = items => new Function('$input', '$', huf)({ all: () => items.map(json => ({ json })) }, n => one(n === 'Config' ? C : {}));
eq(hufRun([{ address: 'ok' }, { address: 'ok' }]), [], 'all Holds writes done: no failure row');
const hr = hufRun([{ address: 'ok' }, { error: { message: '429 - Too many requests', httpCode: '429' } }, { error: { httpCode: '429' } }]);
ok(hr.length === 1 && hr[0].json.Company === '(holds update)' && /2 of 3 writes failed after 5 tries \(HTTP 429 x2\)/.test(hr[0].json.Reason), 'a 429 storm left over: one "(holds update)" Holds row ' + JSON.stringify(hr[0] && hr[0].json.Reason));
const hu = read('holds_updates.js');
ok(/address: `\$\{letter\(cDate\)\}\$\{row\}:\$\{letter\(last\)\}\$\{row\}`/.test(hu) && /continue;\n  out\.push/.test(hu), 'Holds Updates: one range per row, only when a value changes');
ok(/batchInterval: 700 \} \} \} \}, retry\(5, 5000\)/.test(fs.readFileSync(new URL('../src/build.mjs', import.meta.url), 'utf8')), 'Update Holds paced with 5 tries');

// ---- Muiz's own note on an Expired row ----
eq(H.ownNoteOf('No contact: model found no qualifying contact. Searched hiring_manager+team_lead: 10 results, 8 plausible. resume not uploading due to error, try again later Posting over 7 days old when added (posted 29 Oct); kept.\nExpired 2026-11-20: no longer on the board, set by agent.'),
  'resume not uploading due to error, try again later Posting over 7 days old when added (posted 29 Oct); kept.', 'his words inside an agent line are found');
eq(H.ownNoteOf('Years not stated. No contact: model found no qualifying contact. Tools named: SQL, Python.\nExpired 2026-11-20: job page gone (HTTP 404), set by agent (open check).'), '', 'agent lines only: no own note');
eq(H.ownNoteOf('New (24h). Pack: private/Applications/2026-11-19/X_Y/ Tools named: Power BI.\nApplied: confirmation email 2026-11-19\nInbox 2026-11-19: confirmation, set by agent'), '', 'pack, inbox and applied lines are the agent\'s');
ok(/own_note/.test(read('summary_build.js')) && /you had a note on this row/.test(read('summary_build.js')), 'summary email: an Expired row with your own note is flagged');

console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
