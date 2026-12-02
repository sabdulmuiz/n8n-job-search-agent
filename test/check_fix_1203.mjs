// Checks the 3 Dec 2026 early request outside n8n, on made-up companies and texts: the fit adjustments in code (eligibility,
// seniority, experience match: fitAdjust), the Account Manager exception, the Netherlands IND register (nlIndex, nlFind),
// the Irish salary floor, the Gulf sales share and hire-from-abroad boost (gulfSalesOrder, abroadBoost), the UK right-to-work
// line rule and the fit re-score of Shortlisted rows (private re-score helper logic: fitRescorePlan).
// Usage: node test/check_fix_1203.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-03T02:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-12-03', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.today = '2026-12-03'; C.started_ms = NOW;
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const H = new Function('$', read('_helpers.js') + '\nreturn { agencyWhy, fitAdjust, nlIndex, nlFind, faYearlyEur, gulfSalesOrder, abroadBoost, fitRescorePlan, isGulfSales };')(n => n === 'Config' ? one(C) : one({}));

ok(C.fit_adjust.enabled && C.fit_adjust.tier_a_min === 85 && C.fit_adjust.not_pick_below === 75 && C.prompt_versions.score === 'score-v42', 'config: fit_adjust on, Tier A from 85, Not a pick under 75, score-v42');

// ---- Part 1: the seven kinds of rejected 90-100 roles (made-up companies; texts modelled on the real postings) ----
const reg = H.nlIndex('<table><tr><th>Organisation</th><td>KVK</td></tr><tr><th scope="row">Brightdune B.V.</th><td>1</td></tr><tr><th scope="row">Tulpgrid Services B.V.</th><td>2</td></tr>' +
  '<tr><th scope="row">Polderpay Sales B.V.</th><td>3</td></tr><tr><th scope="row">Harbourleaf Holiday Parks B.V.</th><td>4</td></tr></table><p>last updated on 1 December 2026</p>');
ok(reg.rows === 4 && reg.date === '1 December 2026', 'nlIndex: reads the register table rows and its date');
const nl = name => H.nlFind(name, reg, { 'Mistral Homes': 'Harbourleaf Holiday Parks B.V.', 'Canalside Data': '' });
ok(nl('Brightdune').status === 'Yes' && nl('Tulpgrid').status === 'Yes' && nl('Polderpay').status === 'Yes', 'nlFind: exact name and same-brand entities (Services, Sales) are recognised sponsors');
ok(nl('Mistral Homes').status === 'Yes' && nl('Canalside Data').status === 'No' && nl('Fjordline Analytics').status === 'No', 'nlFind: confirmed names win; a confirmed blank and a name not on the register are No');
ok(nl('Harbourleaf').status === 'Check' && nl('Brightdune (B Corp)').status === 'Yes', 'nlFind: a loose name is Check; a bracket tail is tried without it');
const base = { market: 'UK', salary: '', nl_sponsor: null };
const fa = o => H.fitAdjust({ ...base, ...o });
const notChecked = fa({ title: 'Business Analyst', market: 'Netherlands', text: 'You have 2+ years of experience.' });
ok(notChecked.total === -15 && /NL employer's IND sponsor status not checked/.test(notChecked.note), 'NL: register not reachable = eligibility -15');
ok(/^NL: employer not an IND recognised sponsor/.test(fa({ title: 'RevOps Specialist', market: 'Netherlands', nl_sponsor: nl('Fjordline Analytics') }).hold), 'NL: an employer not on the register is held');
ok(fa({ title: 'Revenue Operations Specialist', market: 'Netherlands', nl_sponsor: nl('Brightdune') }).total === 0, 'NL: a recognised sponsor has no eligibility penalty');
ok(fa({ title: 'Associate Analyst Sales Operations', market: 'Netherlands', nl_sponsor: nl('Harbourleaf') }).total === -15, 'NL: an unclear register match = -15');
const crm = fa({ title: 'RevOps Specialist', text: 'Key responsibilities: own the day-to-day administration, governance and optimisation of HubSpot. Develop reporting.' });
ok(crm.total === -10 && /CRM admin/.test(crm.note), 'experience: owning HubSpot administration (the RevOps specialist) = -10');
const ba = fa({ title: 'Junior Business Analyst', text: 'Experience using process mapping tools such as Visio. Familiarity with Agile delivery environments and tools such as Jira.' });
ok(ba.total === -10 && /Jira\/Agile\/UAT/.test(ba.note), 'experience: Visio, Agile and Jira asked = one gap, -10');
const two = fa({ title: 'Business Analyst', text: 'You must have strong Jira and UAT experience. Proven experience with Alteryx workflows is essential.' });
ok(two.total === -20, 'experience: two gaps = -20 (the cap)');
ok(fa({ title: 'Business Analyst', text: 'Nice to have: Jira. Alteryx is a plus.' }).total === 0, 'experience: nice-to-have tools are not penalised');
ok(fa({ title: 'Data Engineer', text: 'You have hands-on experience with Spark, Scala and Kubernetes.' }).total === -20 && fa({ title: 'Analytics Engineer', text: 'Spark and Kubernetes.' }).total === 0,
  'experience: a pure data engineering role on a stack he lacks = -20; Analytics Engineer is not one');
// seniority
ok(fa({ title: 'Senior Data Analyst' }).total === -15 && fa({ title: 'Sr. RevOps Analyst' }).total === -15 && fa({ title: 'Growth Operations Manager' }).total === -15 && fa({ title: 'Head of RevOps' }).total === -15,
  'seniority: Senior, Sr, Manager and Head titles = -15');
ok(fa({ title: 'Business Analyst', text: 'You have at least 5 years of experience.' }).total === -15 && fa({ title: 'Business Analyst', text: 'You have 4+ years of experience in analytics.' }).total === -8,
  'seniority: 5+ years asked = -15, 4 years = -8');
ok(fa({ title: 'Account Manager, SMB' }).total === 0 && fa({ title: 'Key Account Manager' }).total === 0 && fa({ title: 'Account Manager II' }).total === 0 && fa({ title: 'Product Manager II' }).total === 0,
  'seniority: Account Manager, Key Account Manager and "Manager II" titles are not senior');
ok(fa({ title: 'Senior Account Manager' }).total === -15 && fa({ title: 'Lead Generation Specialist' }).total === 0, 'seniority: Senior Account Manager still -15; "Lead Generation" is not a level');
ok(fa({ title: 'Senior Business Analyst', text: 'You have 6 years of experience.' }).total === -15, 'seniority: a senior title and 5+ years count once');
// the seven: every one now scores lower than its raw 90-100, except where its text shows nothing the rules read
const seven = [
  ['rejected case 1 (NL, register unreachable)', { title: 'Business Analyst', market: 'Netherlands', salary: '€4,253 per month' }],
  ['rejected case 2 (NL, not on register)', { title: 'Revenue Operations Specialist', market: 'Netherlands', nl_sponsor: nl('Fjordline Analytics') }],
  ['rejected case 3 (NL, unclear)', { title: 'Associate Analyst Sales Operations', market: 'Netherlands', nl_sponsor: nl('Harbourleaf') }],
  ['rejected case 4 (NL, unclear)', { title: 'Business Analyst - Mortgage Lending', market: 'Netherlands', nl_sponsor: nl('Harbourleaf') }],
  ['rejected case 5 (UK, CRM admin)', { title: 'RevOps Specialist', text: 'Own the day-to-day administration, governance and optimisation of HubSpot.' }],
  ['rejected case 6 (UK, Jira/Agile)', { title: 'Junior Business Analyst', text: 'Experience using process mapping tools such as Visio. Familiarity with Agile delivery and Jira.' }],
];
for (const [label, o] of seven) { const a = fa(o); ok(a.total < 0 || !!a.hold, `rejected 90-100 kind scores lower now: ${label} (${a.hold || a.total})`); }
ok(!!H.agencyWhy('Jumpstart', 'GTM Retention at VC backed Fashion Tech scaleup', '') && fa({ title: 'GTM Retention', text: 'Experience building automations.' }).total === 0,
  'rejected case 7 (an agency posting, employer unnamed) is caught by the agency rule, not the fit adjustments');

// ---- Part 3: Ireland ----
ok(H.faYearlyEur('€3,000 per month') === 36000 && H.faYearlyEur('€65k per year') === 65000 && H.faYearlyEur('€35,000 to €45,000 per year') === 35000 && Number.isNaN(H.faYearlyEur('£40,000 per year')), 'faYearlyEur: monthly x 12, k, the lower end of a range; non-EUR not read');
ok(/^IE: below Critical Skills minimum \(EUR 40,904\)$/.test(fa({ title: 'Data Analyst', market: 'Ireland', salary: '€36,000 per year' }).hold), 'IE: a stated salary under EUR 40,904 is held');
const ieNo = fa({ title: 'Data Analyst', market: 'Ireland', salary: '' });
ok(ieNo.total === -5 && ieNo.missing.includes('salary (IE permit minimum)') && fa({ title: 'Data Analyst', market: 'Ireland', salary: '€45,000 per year' }).total === 0, 'IE: no salary = -5 and Missing Info; above the floor = 0');
ok(fa({ title: 'Data Analyst', market: 'UAE' }).total === 0 && fa({ title: 'Data Analyst', market: 'Pakistan' }).total === 0, 'Gulf and Pakistan: no permit penalty');

// ---- Part 1.4: re-score plan for a Shortlisted row ----
const plan = r => H.fitRescorePlan(r, '2026-12-03');
const p1 = plan({ id: 1, fit: 95, tier: 'A', status: 'Shortlisted', notes: '', adj: { total: -15, note: 'Fit Adjust: seniority −15: "manager" in the title', parts: [{ why: '"manager" in the title' }] } });
ok(p1.fit === 80 && p1.tier === 'B' && !p1.not_pick, 're-score: 95 - 15 = 80, under 85 = Tier B');
const p2 = plan({ id: 2, fit: 85, tier: 'A', status: 'Shortlisted', notes: '', adj: { total: -20, note: 'Fit Adjust: experience −20', parts: [{ why: 'core requirement he lacks: CRM admin' }] } });
ok(p2.fit === 65 && /^Not a pick 2026-12-03: fit adjusted \(core requirement he lacks: CRM admin\)$/.test(p2.not_pick), 're-score: under 75 = "Not a pick 2026-12-03: fit adjusted (<reason>)"');
ok(plan({ id: 3, fit: 95, tier: 'A', status: 'Shortlisted', notes: 'Fit set by me 1 Dec', adj: { total: -15, parts: [{ why: 'x' }] } }).skip === 'fit set by me', 're-score: "Fit set by me" rows are never changed');
ok(plan({ id: 4, fit: 95, tier: 'A', status: 'Applied', notes: '', adj: { total: -15, parts: [{ why: 'x' }] } }).skip === 'not Shortlisted', 're-score: only Shortlisted rows');
ok(plan({ id: 5, fit: 95, tier: 'A', status: 'Shortlisted', notes: 'Fit Adjust 2026-12-03: raw 95', adj: { total: -15, parts: [{ why: 'x' }] } }).skip === 'already adjusted', 're-score: a row already adjusted is not adjusted twice');

// ---- Part 4: Gulf sales share and hire-from-abroad boost ----
ok(H.isGulfSales({ market: 'UAE', role: 'Key Account Manager' }) && H.isGulfSales({ market: 'Saudi Arabia', role: 'Account Executive' }) && H.isGulfSales({ market: 'Qatar', role: 'Business Development Manager' }) &&
  !H.isGulfSales({ market: 'UAE', role: 'Business Development Representative' }) && !H.isGulfSales({ market: 'UK', role: 'Account Executive' }), 'Gulf sales: AM, KAM, AE and BD Manager in UAE/KSA/Qatar; never SDR/BDR, never outside the Gulf');
const gl = [1, 2, 3, 4, 5, 6].map(i => ({ id: i, market: 'UAE', role: 'Business Analyst' })).concat([7, 8, 9].map(i => ({ id: i, market: 'UAE', role: 'Account Executive' })), [{ id: 10, market: 'UK', role: 'Business Analyst' }]);
const ord = H.gulfSalesOrder(gl).map(x => x.id);
const firstSix = ord.filter(id => id !== 10).slice(0, 6);
ok(firstSix.filter(id => id >= 7).length === 2, 'Gulf sales share: about 1 in 3 of the first Gulf places go to account manager / AE roles when enough qualify');
ok(H.abroadBoost({ market: 'UAE', company: 'Dunecrest Group', text: 'Relocation package and visa provided.' }) === 3 && H.abroadBoost({ market: 'UAE', company: 'Small Shop', text: 'Join us.' }) === 0 && H.abroadBoost({ market: 'UK', text: 'visa provided' }) === 0,
  'hire-from-abroad boost: +3 for a Gulf posting that offers relocation or a visa; 0 otherwise');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
