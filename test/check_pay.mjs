// Checks the shared text clean-up and pay format (score-v32) outside n8n: HTML entities, mojibake, odd spaces and dashes, and
// pay from each source's own format (structured fields and job text), in one form. Samples follow each system's real format;
// company names are made up.
// Usage: node test/check_pay.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-19T07:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-19', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\nreturn { fixText, stripHtml, payFmt, salaryOf, ldPay, csFromLd, careersCheckFailed, ocCompanyLink };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const eq = (got, want, msg) => ok(got === want, `${msg}: ${JSON.stringify(got)}${got === want ? '' : ' (want ' + JSON.stringify(want) + ')'}`);
const pay = (raw, m = '') => H.payFmt(raw, m).text;

// ---- text clean-up ----
eq(H.fixText('strategy &amp; operations'), 'strategy & operations', 'named entity');
eq(H.fixText('&euro;56,500 &pound;45k &#8364;450 &#163;30 &#x20AC;70'), '€56,500 £45k €450 £30 €70', 'currency entities, named, decimal and hex');
eq(H.fixText('R&amp;amp;D'), 'R&D', 'double-encoded entity');
eq(H.fixText('Â£45,000 â‚¬3,500 CafÃ© â€“ Dubai'), '£45,000 €3,500 Café - Dubai', 'mojibake (UTF-8 read as Windows-1252) repaired');
eq(H.fixText('AED 20,000​– 25,000'), 'AED 20,000- 25,000', 'no-break, zero-width and narrow spaces, en dash');
eq(H.stripHtml('&lt;div class=&quot;pay-range&quot;&gt;&lt;span&gt;&amp;euro;56,500&lt;/span&gt;&lt;span class=&quot;divider&quot;&gt;&amp;mdash;&lt;/span&gt;&lt;span&gt;&amp;euro;70,000 EUR&lt;/span&gt;&lt;/div&gt;'),
  '€56,500 - €70,000 EUR', 'Greenhouse content (escaped HTML with escaped entities)');

// ---- pay: one format for every source ----
eq(pay('USD 100000-120000 per year salary'), '$100,000 to $120,000 per year', 'Lever salaryRange (currency, min, max, interval)');
eq(pay('€56.5K – €70K • Offers Equity'), '€56.5k to €70k per year (period guessed)', 'Ashby compensationTierSummary: k kept, equity cut');
eq(pay('£45,000.00/yr £55,000.00/yr'), '£45,000 to £55,000 per year', 'LinkedIn (Apify salaryInfo): two figures with no separator');
eq(pay('€450.00/daily €550.00/daily'), '€450 to €550 per day', 'LinkedIn day rate');
eq(pay('AED 20,000 - 25,000 per month'), 'AED 20,000 to 25,000 per month', 'Bayt / GulfTalent: code, range, month');
eq(pay('SAR 15000 monthly'), 'SAR 15,000 per month', 'SAR monthly');
eq(pay('QAR 18,000'), 'QAR 18,000 per month (period guessed)', 'QAR with no period: monthly in the Gulf');
eq(pay('Rs 150,000 - Rs 200,000 a month'), 'PKR 150,000 to 200,000 per month', 'Indeed Pakistan: Rs');
eq(pay('PKR 250000'), 'PKR 250,000 per month (period guessed)', 'PKR with no period');
eq(pay('OMR 1,200 per month'), 'OMR 1,200 per month', 'OMR');
eq(pay('€3500', 'Netherlands'), '€3,500 per month (period guessed)', 'Netherlands monthly figure with no period (Basic-Fit)');
eq(pay('€4,253', 'Netherlands'), '€4,253 per month (period guessed)', 'Netherlands monthly figure with no period (Landal)');
eq(pay('€58 per hour'), '€58 per hour', 'hourly rate kept whole');
eq(pay('£35,000 - £40,000 per annum'), '£35,000 to £40,000 per year', 'UK per annum');
eq(pay('$95,000 — $110,000 USD'), '$95,000 to $110,000 per year (period guessed)', 'Greenhouse pay range (em dash, code after)');
eq(pay('EUR 56.500 - 70.000 per year'), '€56,500 to €70,000 per year', 'European thousands dots');
eq(pay('€3,500 per month (€42,000 a year)'), '€3,500 per month', 'a second statement of the same pay is not a range');
eq(pay('GBP 12,000'), 'GBP 12,000'.replace('GBP ', '£') + ' (period not stated)', 'a figure that could be either: period not stated');
{ const c = H.payFmt('USD 2,000 per year'); ok(c.text === '' && /yearly figure under 10,000/.test(c.note), 'implausible yearly figure (Canonical): not the salary, a note instead'); }
{ const t = H.payFmt('$25.75'); ok(t.text === '' && /bare figure/.test(t.note), 'bare figure with no period (Twilio): not the salary, a note instead'); }
eq(pay(''), '', 'nothing in, nothing out');

// ---- pay found in job text (Workday, SmartRecruiters, Teamtailor, Recruitee, BambooHR, Breezy, Zoho, Personio, JazzHR, Jobvite, Taleo, Talentera, browser) ----
eq(pay(H.salaryOf(H.stripHtml('<p>Salary: &euro;58 per hour, 32 hours a week.</p>'))), '€58 per hour', 'job text: hourly rate is read whole (ARM)');
eq(pay(H.salaryOf('Base pay range: $120,000 - $150,000 per year plus bonus.')), '$120,000 to $150,000 per year', 'Workday pay text');
eq(pay(H.salaryOf('We offer a monthly salary of AED 25,000 plus housing.')), 'AED 25,000 per month (period guessed)', 'job text, Gulf monthly');
eq(pay(H.salaryOf('Day rate: £450 - £550 per day inside IR35.')), '£450 to £550 per day', 'contract day rate in text');
eq(pay(H.salaryOf('Compensation: SAR 18,000 - 22,000 monthly, plus allowances.')), 'SAR 18,000 to 22,000 per month', 'job text: SAR range');
eq(H.salaryOf('A learning budget of €1,000 per year and a salary of €4,000 per month.'), '€4,000 per month', 'a learning budget is not the salary');
eq(pay(H.ldPay({ '@type': 'MonetaryAmount', currency: 'GBP', value: { '@type': 'QuantitativeValue', minValue: 40000, maxValue: 48000, unitText: 'YEAR' } })), '£40,000 to £48,000 per year', 'schema.org baseSalary (own sites, JazzHR, Talentera)');
{ const p = H.csFromLd({ title: 'Analyst', baseSalary: { currency: 'AED', value: { value: 22000, unitText: 'MONTH' } } }, { platform: 'jazzhr' }); eq(pay(p.salary), 'AED 22,000 per month', 'careers readers keep the schema.org pay'); }

// ---- score-v32 items 1 and 3: failed careers checks, the company's own link ----
const row = o => o;
ok(H.careersCheckFailed(row({ Company: 'X', 'Careers Board': 'browser run 2026-11-18: no job list on the page' }), new Set(), new Set())
  && H.careersCheckFailed(row({ Company: 'X', 'Careers Board': 'acme.wd3/External' }), new Set(['acme.wd3/external']), new Set())
  && H.careersCheckFailed(row({ Company: 'Blocked Co', 'Careers Board': 'host.example' }), new Set(), new Set(['blocked co']))
  && !H.careersCheckFailed(row({ Company: 'Fine Co', 'Careers Board': 'fine.wd3/Careers' }), new Set(['other/board']), new Set()),
  'a failed careers check: no job list, a board today\'s check could not read, a blocked site; a board read fine is not');
eq(H.ocCompanyLink({ 'Job Link': 'https://www.linkedin.com/jobs/view/4100000001/', 'Apply Link': 'https://jobs.lever.co/acme/123' }), 'https://jobs.lever.co/acme/123',
  'open check: a LinkedIn Job Link no longer hides the company\'s own Apply Link');

console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
