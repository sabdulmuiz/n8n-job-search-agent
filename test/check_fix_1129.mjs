// Checks the 29 Nov 2026 fix request outside n8n, on made-up postings: "Mgr", "Snr", "Sr." read as Manager / Senior, company
// taglines cut after a dash, the low-pay note and pick filter for senior/manager titles, country codes and job text as the
// location, and the open check skipping LinkedIn job pages a day after a first-request block (Config).
// Usage: node test/check_fix_1129.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-29T07:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-29', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js') +
  '\nreturn { salaryOf, payFmt, consultingManager, seniorityPoints, yearsRangeSenior, hasKw, coName, packDirName, lowPayWhy, pickWhy, marketInfo, textMarket, srcTierEst, xlDate };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// 1: abbreviations
ok(!!H.consultingManager('Senior Consultant / Mgr - Dublin', 'Consulting', 'Advise clients on data.'), '"Senior Consultant / Mgr": consulting manager hold');
ok(!!H.consultingManager('Mgr. Strategy', 'Consulting', ''), '"Mgr." read as Manager');
ok(!H.consultingManager('Senior Consultant - Dublin', 'Consulting', ''), 'a plain Senior Consultant is not a manager');
ok(H.seniorityPoints('Snr Business Analyst', NaN, 25).cap_b === true && H.seniorityPoints('Sr. Data Analyst', NaN, 25).cap_b === true, '"Snr" and "Sr." are senior titles');
ok(H.seniorityPoints('Business Analyst', NaN, 25).cap_b !== true, 'a plain analyst title is not senior');
ok(!!H.yearsRangeSenior('Snr Analyst', 'You have 3-5 years of experience in analytics.'), '"Snr" title with a 3-5 years range is held');
ok(H.hasKw('Sr. Product Manager', 'senior') && H.hasKw('Mgr, Revenue Operations', 'manager'), 'keyword checks read the abbreviations');
ok(H.srcTierEst({ title: 'Snr Revenue Analyst', description: 'x'.repeat(400) }) === 'B', 'role-first tier estimate reads "Snr"');
ok(!H.hasKw('Salary SR 12,000', 'senior'), '"SR 12,000" (riyals) is not read as Senior');
// 2: company taglines
ok(H.coName('HyROI Solutions- An ISO-certified company') === 'HyROI Solutions', '"HyROI Solutions- An ISO-certified company" -> "HyROI Solutions"');
ok(H.coName('Brightline Data - Your trusted analytics partner') === 'Brightline Data', 'a "your ..." tagline is cut');
ok(H.coName('PwC - Middle East') === 'PwC - Middle East' && H.coName('Rolls-Royce') === 'Rolls-Royce' && H.coName('Mercedes-Benz Group') === 'Mercedes-Benz Group', 'names with a dash that belongs to them are kept');
ok(H.coName('FansPass | Second Name') === 'FansPass', 'the bar cut still works');
ok(/^HyROISolutions_BusinessAnalyst$/.test(H.packDirName('HyROI Solutions- An ISO-certified company', 'Business Analyst')), 'pack folder uses the cut name');
// 3: low pay
const lp = H.lowPayWhy('Senior Lead Generation & Sales Operations Manager', '$500 per month', 'Pakistan');
ok(/^Check level and pay:/.test(lp), 'senior/manager title at USD 500 a month: "Check level and pay"');
ok(!H.lowPayWhy('Business Analyst', '$500 per month', 'Pakistan'), 'a non-senior title gets no low-pay note');
ok(!H.lowPayWhy('Senior Business Analyst', 'AED 25,000 per month', 'UAE'), 'a normal UAE senior salary gets no note');
ok(!!H.lowPayWhy('Sr. Revenue Operations Manager', 'AED 6,000 per month', 'UAE'), 'AED 6,000 a month for a senior UAE role gets the note');
ok(!H.lowPayWhy('Senior Analyst', '$500 (period not stated)', 'Remote'), 'no period: no note');
const today = H.xlDate('2026-11-29');
const pr = { status: 'Shortlisted', applied: '', tier: 'A', fit: 92, posted: today, market: 'Pakistan', track: 'GTM', company: 'Made Up Phones' };
ok(H.pickWhy({ ...pr, role: 'Senior Sales Operations Manager', salary: '$500 per month' }, today) === 'low pay', 'low pay: never a daily pick');
ok(H.pickWhy({ ...pr, role: 'Sales Operations Analyst', salary: '$500 per month' }, today) === '', 'an analyst at the same pay is still a pick');
ok(H.pickWhy({ ...pr, role: 'Ops Lead', salary: '', notes: 'x\nCheck level and pay: ...' }, today) === 'low pay', 'a "Check level and pay" Notes line keeps the row out of the picks');
const mp = 'Must be available during Florida, USA business hours. Compensation Starting Salary: \u0024500 USD/month Opportunity for growth.';
ok(H.payFmt(H.salaryOf(mp), 'Pakistan', mp).text === '\u0024500 per month', '"\u0024500 USD/month" keeps its period');
// 4: location
ok(H.marketInfo('GB', false).market === 'UK' && H.marketInfo('Belfast, GB', false).market === 'UK' && H.marketInfo('Stockport, GB', false).market === 'UK', 'JSearch country codes: "GB" is UK');
ok(H.marketInfo('Hoofddorp (On-site)', false).market === 'Netherlands', 'Hoofddorp is the Netherlands');
ok(H.marketInfo('Paris, Île-de-France, France', false).market === '', 'Paris is none of your markets');
ok(H.marketInfo('US', false).market === '' , '"US" is not taken as the Remote market');
ok((H.textMarket('Business Analyst - London', '') || {}).market === 'UK', 'title "Business Analyst - London" gives UK');
ok((H.textMarket('Revenue Analyst', 'About us... Location: Dubai, UAE. Hybrid.') || {}).market === 'UAE', '"Location: Dubai" in the text gives UAE');
ok(H.textMarket('Revenue Analyst', 'We sell to customers in Dubai and London.') === null, 'places named in passing do not count');
// 5: open check config
ok(C.open_check.skip_li_after_block === true, 'open check skips LinkedIn job pages a day after a first-request block');
const plan = read('sources_plan.js'), li = read('sources_linkedin.js');
ok(/oc_backoff/.test(plan) && /liBack \? 0 :/.test(li), 'Plan Sources sets oc_backoff and the open check uses no LinkedIn pages then');

console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
