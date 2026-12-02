// Checks the 21 Nov 2026 fix list (score-v35) outside n8n, on made-up and quoted postings: the years range on a senior title,
// residence wording (Pleo), years of residence are not years of experience, Google redirect links, the " | second name" cut,
// agencies, and the LinkedIn spacing guard's config.
// Usage: node test/check_fix_1121.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-21', toMillis: () => Date.parse('2026-11-21T02:45:00Z') };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const FixedDate = class extends Date { static now() { return Date.parse('2026-11-21T02:45:00Z'); } };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), FixedDate)[0].json;
const helpers = read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js');
const H = new Function('$', helpers + '\nreturn { yearsIn, yearsRangeSenior, yearsRangeReason, residenceNeeded, googleRedirect, coName, agencyWhy, srcDrop, srcUnwrap, srcTextCheck };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// item 3: a range on a senior title is held; a plain analyst title reads the lower figure
const wt = 'WeTrackAds is hiring a Growth & GTM Manager. You have 3-5 years of experience in B2B growth or go-to-market roles.';
ok(!!H.yearsRangeSenior('Growth & GTM Manager', wt) && /^Years asked above 3 \(range, senior title\)/.test(H.yearsRangeReason(H.yearsRangeSenior('Growth & GTM Manager', wt))), 'WeTrackAds Growth & GTM Manager, "3-5 years": held (range, senior title)');
ok(!H.yearsRangeSenior('Business Analyst', 'You have 3-5 years of experience with SQL and dashboards.') && H.yearsIn('You have 3-5 years of experience with SQL and dashboards.').n === 3, 'Business Analyst, "3-5 years": passes (the lower figure, 3)');
ok(!!H.yearsRangeSenior('Senior Revenue Analyst', 'You bring 3 to 5 years of experience in revenue operations.') && !H.yearsRangeSenior('Senior Revenue Analyst', 'You bring 2 to 3 years of experience in revenue operations.'), 'Senior title: "3 to 5" held, "2 to 3" passes');
// item 13: years of residence, citizenship or clearance are not years of experience
ok(!(H.yearsIn('SC clearance requires 5 years (continuous) residence in the UK. 2+ years of experience in analytics.').n > 3), 'Accenture: "5 years (continuous) residence" is not experience');
ok(!(H.yearsIn('You must have lived in the UK for the last 5 years to obtain clearance.').n > 3), '"lived in the UK for the last 5 years": not experience');
// item 10: Pleo's wording (Market Other, limited to Lisbon and Madrid)
const pleo = 'GTM Enablement Associate. This role is based in Lisbon or Madrid. To be considered, you must already be based in Portugal or Spain with a valid right to work, as we cannot sponsor a visa for this role.';
const rp = H.residenceNeeded(pleo, 'Other');
ok(!!rp && /Portugal|Spain/.test(rp.country || '') && /already be based in|cannot sponsor a visa/i.test(rp.quote || ''), `Pleo: held "Needs ${rp && rp.country} residence or work permit" ("${rp && rp.quote}")`);
ok(!!H.residenceNeeded('We are unable to offer visa sponsorship for this position. Based in Dublin.', 'Ireland') && !!H.residenceNeeded('Candidates must be based in Ireland or the UK and have the right to work there.', 'Ireland'), '"unable to offer visa sponsorship" and "based in X or Y ... right to work" are held');
ok(!H.residenceNeeded('This role is based in Dubai. You will join our analytics team.', 'UAE'), '"based in <city>" alone counts for nothing');
// item 12: Google redirect links
ok(H.googleRedirect('https://www.google.com/url?q=https://boards.greenhouse.io/x/jobs/1&sa=D') === 'https://boards.greenhouse.io/x/jobs/1' && H.googleRedirect('https://www.google.com/goto?url=CAESABC') === ''
  && H.googleRedirect('https://boards.greenhouse.io/x/jobs/1') === null, 'Google redirect: real link taken; opaque goto link gives none; other links untouched');
ok(H.srcDrop({ title: 'Business Analyst', market: 'UAE', link: '', company_link: '' }) === 'no link' && H.srcDrop({ title: 'https://www.google.com/goto?url=X', market: 'UAE', link: 'https://x.example/1' }) === 'link as title', 'source roles: no link or a link as title are dropped before any page is read');
// item 14: " | second name"
ok(H.coName('AIHR | Academy to Innovate HR') === 'AIHR' && H.coName('FansPass | فانز باس') === 'FansPass' && H.coName('AIHR ｜ Academy') === 'AIHR', '" | second name" is cut (any bar character)');
// items 1, 9: agencies
ok(!!H.agencyWhy('Jumpstart', 'GTM Retention', '') && !!H.agencyWhy('Harnham', 'BI Analyst', '') && !!H.agencyWhy('HR Ways - Hiring Tech Talent', 'Associate', '') && !!H.agencyWhy('360 Search', 'Sales Ops', ''), 'Jumpstart, Harnham, HR Ways and 360 Search count as agencies');
// item 17: LinkedIn spacing
ok(C.sources.linkedin.min_gap_min >= 15, 'LinkedIn: at least 15 minutes between runs that read LinkedIn');
// item 4: re-score settings
ok(C.daily_picks.rescore && C.daily_picks.rescore.enabled && C.daily_picks.rescore.max >= 1, 'picks: candidates with no saved text are re-scored first');
// queue 3: inbox catch-up after a pause: back to the last live run (at most catchup_max_days), not only inbox.days
{ const code = read('inbox_start.js').replace('//@helpers', read('_helpers.js'));
  const run = runs => new Function('$', code)(n => n === 'Config' ? one(C) : { first: () => ({ json: runs[0] || {} }), all: () => runs.map(j => ({ json: j })) })[0].json;
  const start = Date.parse('2026-11-21T02:45:00Z'), xl = ms => (ms - Date.parse('1899-12-30T00:00:00Z')) / 864e5;
  const a = run([{ mode: 'live', date: xl(start - 86400e3) }]), b = run([{ mode: 'live', date: xl(start - 5 * 86400e3) }, { mode: 'paused', date: xl(start - 86400e3) }]), c = run([{ mode: 'live', date: xl(start - 40 * 86400e3) }]);
  ok(a.days === 2 && !a.catch_up && b.days === 6 && b.catch_up && c.days === 14, `inbox: 2 days after a normal day; after a pause back to the last live run (${b.days} days); at most 14 (${c.days})`); }
// 27 Nov pm: a re-scored pick's new Fit Score (and Tier) is written back with one Notes line; a value changed since the run read it is kept
await (async () => {
  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  const its = a => ({ first: () => ({ json: a[0] }), all: () => a.map(j => ({ json: j })) });
  const s = read('expired_updates.js').replace('//@helpers', read('_helpers.js'));
  const head = ['ID', 'Status', 'Applied Date', 'Tier', 'Fit Score', 'Next Action', 'Notes'];
  const values = [head, [11, 'Shortlisted', '', 'A', 95, 'Apply', 'old note'], [12, 'Shortlisted', '', 'A', 70, 'Apply', ''],
    [13, 'Applied', 46000, 'A', 90, 'Apply', ''], [14, 'Shortlisted', '', 'A', 90, 'Apply', '']];
  const fu = [{ id: 11, fit_old: '95', fit_new: 78, tier_old: 'A', tier_new: 'B', note: 'Re-scored from posting 2026-11-21: 95 -> 78 (Tier A -> B).' },
    { id: 12, fit_old: '90', fit_new: 88, tier_old: 'A', tier_new: 'A', note: 'x' },          // cell now 70: you changed it, kept
    { id: 13, fit_old: '90', fit_new: 86, tier_old: 'A', tier_new: 'A', note: 'x' },          // applied meanwhile: left alone
    { id: 14, fit_old: '90', fit_new: 92, tier_old: 'A', tier_new: 'A', note: 'Re-scored from posting 2026-11-21: 90 -> 92.' }];
  const nodes = { Config: [C], 'Expired Rows': [{ expired: [], li_links: [], posting_closed: [], fit_updates: fu, pick_updates: [{ id: 14, rank: 2, note_add: 'Filled from 80-84 2026-11-21' }] }] };
  const out = (await new AsyncFn('$', '$input', s)(nm => its(nodes[nm]), its([{ address: "'Pipeline'!A1:G5", values }]))).map(i => i.json);
  const at = a => (out.filter(o => o.address === a).pop() || {}).values;
  ok(String(at('E2')) === '78' && String(at('D2')) === 'B' && String(at('G2')) === 'old note\nRe-scored from posting 2026-11-21: 95 -> 78 (Tier A -> B).', 're-score: new Fit Score, Tier and one Notes line written');
  ok(!at('E3') && !at('G3') && !at('E4'), 're-score: a Fit Score changed since the run read it, or an applied row, is not touched');
  ok(String(at('E5')) === '92' && !at('D5') && String(at('G5')) === 'Re-scored from posting 2026-11-21: 90 -> 92.\nFilled from 80-84 2026-11-21', 're-score: Tier unchanged is not written; a pick Notes line adds to the re-score note');
})();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
