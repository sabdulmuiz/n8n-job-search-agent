// Checks the 28 Nov 2026 fix request outside n8n, on made-up postings: new agencies and go-between name rules (Visa the
// payments company is not one), agencies are never picks, the new residence wording, the paid job-assistance / task-job
// check, the inbox match on the company the subject names, the summary subject, LinkedIn search skip settings and the open
// check's pick routes. Company names are made up except the agency names the request lists.
// Usage: node test/check_fix_1128.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-28T07:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-28', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js') + '\n' + read('_inbox.js') +
  '\nreturn { agencyWhy, pickWhy, residenceNeeded, taskJobQuote, srcTextCheck, inboxMatch, normName, xlDate };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// item 3: agencies and go-betweens
ok(!!H.agencyWhy('Swisslinx Middle East', '', '') && !!H.agencyWhy('Swisslinx', '', '') && !!H.agencyWhy('Infinity Quest', '', '') && !!H.agencyWhy('Wave Visas', '', ''), 'Swisslinx (any region), Infinity Quest, Wave Visas are agencies');
ok(/visas|consultants in/i.test(H.agencyWhy('Wave Visas Immigration Consultants in Delhi', '', '')) || /agency/.test(H.agencyWhy('Wave Visas Immigration Consultants in Delhi', '', '')), 'Wave Visas Immigration Consultants in Delhi: agency');
ok(/immigration/.test(H.agencyWhy('Northstar Immigration Services', '', '')) && /visa/.test(H.agencyWhy('Gulf Visa Hub', '', '')) && /consultants in/i.test(H.agencyWhy('Bright Path Consultants in Lahore', '', '')), 'name words: immigration, visa(s), "consultants in <city>"');
ok(!H.agencyWhy('Visa', '', '') && !H.agencyWhy('Visa Inc', '', '') && !H.agencyWhy('Visa Europe Ltd', '', '') && !H.agencyWhy('Mastercard', '', ''), 'Visa the payments company is not an agency');
const today = H.xlDate('2026-11-28');
const pr = { status: 'Shortlisted', applied: '', tier: 'A', fit: 95, posted: today, market: 'UAE', role: 'Business Analyst', track: 'BA' };
ok(H.pickWhy({ ...pr, company: 'Wave Visas Immigration Consultants in Delhi' }, today) === 'agency' && H.pickWhy({ ...pr, company: 'Harbor Analytics' }, today) === '', 'an agency is never a daily pick; a normal company still is');

ok(H.pickWhy({ ...pr, company: 'Harbor Analytics', notes: 'New (24h).\nNot a pick 2026-11-28: open only to candidates based in the UAE, set by agent (fix run).' }, today) === 'not a pick', 'a row a fix run took out of the picks ("Not a pick <date>:" in Notes) stays out');
// item 4: residence wording
const r1 = H.residenceNeeded('Data Analyst. Applications are open only to candidates based in the United Arab Emirates.', 'UAE');
ok(!!r1 && r1.country === 'UAE', 'Burjline-style: "open only to candidates based in the United Arab Emirates" held');
ok(!!H.residenceNeeded('Applications are open to candidates based in the UAE.', 'UAE'), '"open to candidates based in the UAE" held');
ok(!H.residenceNeeded('Open to candidates based in the UAE or willing to relocate to Dubai.', 'UAE'), '"... or willing to relocate" is not held');
ok(!!H.residenceNeeded('Business Operations Associate. The candidate must be based in Dubai.', 'UAE'), 'Swisslinx-style: "the candidate must be based in Dubai" held');
ok(!!H.residenceNeeded('We consider candidates based in the UAE only.', 'UAE') && !!H.residenceNeeded('Local candidates only.', 'Qatar') && !!H.residenceNeeded('UAE residents only. Apply now.', 'UAE'), '"candidates based in <country> only", "local candidates only", "UAE residents only" held');
ok(!H.residenceNeeded('This role is based in Dubai. You will join our analytics team.', 'UAE'), '"based in <city>" alone still counts for nothing');

// item 4: paid job-assistance and home-based task jobs
ok(!!H.taskJobQuote("Our team will assist you with the next steps through our Job Assistance Service.") && !!H.taskJobQuote('Simple home-based data tasks, paid weekly.') && !!H.taskJobQuote('A small registration fee applies.'), 'strong phrases: job assistance, home-based tasks, registration fee');
ok(!H.taskJobQuote('We will never ask you to pay a fee at any stage of our hiring process.'), '"never pay a fee" alone (real employers write it) is not held');
ok(!!H.taskJobQuote('You will never pay a fee. Bring a reliable computer and a good connection.'), '"never pay a fee" with a second phrase is held');
const tc = H.srcTextCheck({ title: 'Business Analyst', description: 'Explore employment opportunities in the UAE. Potential benefits: Job Assistance Service, relocation assistance. ' + 'x'.repeat(320) }, 'UAE');
ok(!!tc && tc.stage === 'check yourself' && tc.key === 'task job', 'role-first: a job-assistance posting is a "check yourself" hold before scoring');
ok(/taskJobQuote\(p\.title/.test(read('filter_postings.js')) && /'check yourself'/.test(read('filter_postings.js')) && /taskJobQuote\(full\)/.test(read('pick_rescore_rows.js')), 'Filter Postings and the pick re-score use the same check');

// item 5: inbox, several companies named: the subject's company wins
const row = o => ({ get: k => o[k] });
const ashby = row({ ID: '139', Company: 'Ashby', Role: 'GTM Systems Analyst', Status: 'Applied', Notes: '' });
const sf = row({ ID: '120', Company: 'Salesforce', Role: 'Business Analyst', Status: 'Shortlisted', Notes: '' });
const ctx = { companies: new Map([['ashby', { name: 'Ashby', rows: [ashby] }], ['salesforce', { name: 'Salesforce', rows: [sf] }]]), domains: new Map(), contacts: new Map() };
const msg = { id: 'm1', receivedDateTime: '2026-11-27T10:00:00Z', from: { emailAddress: { address: 'hiring@ashbyhq.com', name: 'Ashby Hiring Team' } },
  subject: 'Thanks for your interest in Ashby!', body: { content: 'Thank you for applying for the GTM Systems Analyst role. We have received your application. Experience with Salesforce is a plus.' } };
const m = H.inboxMatch(msg, ctx);
ok(m.pid === '139' && !m.why, `Ashby on Ashby's own board: matched on the company the subject names (${m.why || 'pid ' + m.pid})`);
const msg2 = { ...msg, subject: 'Application received', from: { emailAddress: { address: 'no-reply@ashbyhq.com', name: 'Careers' } },
  body: { content: 'Thank you for applying. Ashby has received your application. Experience with Salesforce is a plus.' } };
ok(/more than one company/.test(H.inboxMatch(msg2, ctx).why || ''), 'neither the subject nor the sender names one: still not matched');

// item 7: summary subject
ok(/roles ready to apply \(target \$\{TGT\}\)/.test(read('summary_build.js')), 'summary subject: "X roles ready to apply (target Y)" (2 Dec 2026, replaces "N picks + 2 backups")');

// item 8: LinkedIn reads
ok(C.sources.linkedin.skip_search_apify === 100 && C.sources.linkedin.block_days === 2, 'LinkedIn: no search after 100+ Apify LinkedIn roles, or after two days blocked on the first request');
ok(/search_skipped/.test(read('sources_linkedin.js')) && /li_first_blocks/.test(read('sources_done.js')) && /plan\.li\.backoff/.test(read('sources_plan.js')) && /search_skipped/.test(read('sources_done.js')), 'skip reasons recorded and reported in the (sources) line');

// item 6: open check pick routes
ok(/pick_routes/.test(read('sources_linkedin.js')) && /board_titles/.test(read('sources_linkedin.js')) && /Careers Page/.test(read('sources_linkedin.js')) && /Picks: \$\{\(OCr\.pick_routes/.test(read('build_run_output.js')), 'open check: picks with no company link use the board check, then the Careers Page; the (open check) line names each pick\'s route');

console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
