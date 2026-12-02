// Checks the markets in Config: Pakistan, the priority order and the currencies used in drafts.
// Usage: node test/check_markets.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-06', toMillis: () => Date.now() };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const helpers = read('_helpers.js');
const H = body => new Function('$', helpers + '\n' + body)(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
ok(H("return marketOfLocation('Karachi, Sindh, Pakistan')") === 'Pakistan' && H("return marketOfLocation('Lahore')") === 'Pakistan' && H("return marketOfLocation('Islamabad, Pakistan')") === 'Pakistan', 'Karachi, Lahore and Islamabad count as Pakistan');
ok(C.markets.Pakistan.gl === 'pk' && C.markets.Pakistan.needs_sponsorship === false, 'Pakistan: Serper country pk, no sponsorship needed');
ok(C.market_priority.map(g => g.join('+')).join(' > ') === 'UAE > Saudi Arabia > UK > Ireland > Qatar > Oman > Netherlands > Pakistan > Remote > Other', 'market priority (score-v18): UAE, Saudi Arabia, UK, Ireland, Qatar, Oman, Netherlands, Pakistan, Remote, then Other');
ok(H("return ['UAE','Saudi Arabia','UK','Ireland','Qatar','Oman','Netherlands','Pakistan','Remote'].map(rankOfMarket).join()") === '0,1,2,3,4,5,6,7,8', 'each market has its own rank');
ok(C.currency.UAE === 'AED' && C.currency.Qatar === 'QAR' && C.currency.UK === 'GBP' && C.currency.Pakistan === 'PKR' && !C.currency.Remote && !C.pkr_per_usd, 'drafts (outreach-v17): each market has its currency, Remote none; fixed figures only (currency_figures)');
ok(C.pipeline_values.markets.includes('Pakistan'), 'Pakistan is written to the Market column (not Other)');
ok(!C.discovery.searches.find(s => s.market === 'UK').start_date && C.sponsor_check.enabled && C.sponsor_check.markets.includes('UK'), 'UK discovery runs now; the sponsor check gates UK companies');
// score-v10: Remote means a role the user can do from Pakistan; other remote roles get Market Other with a note.
const mi = (loc, r) => H(`return marketInfo(${JSON.stringify(loc)}, ${!!r})`);
ok(mi('Remote - US', true).us_residence && mi('Remote - US', true).market === 'Other' && mi('US-CA-Menlo Park', true).us_residence && mi('United States (Remote)', false).us_residence
  && mi('Remote - Washington', true).us_residence && mi('Remote (EST)', true).market === 'Remote' && mi('Remote (EST)', true).auth_check,
  'score-v17: "Remote - US", a US state code (US-CA-), "United States (Remote)" or a US state need US residence; a US time zone alone is Remote, with the text checked');
ok(mi('Remote - Canada', true).market === 'Other', 'a remote role limited to Canada stays Other');
ok(H("return workAuthNeeded('You must be authorized to work in the United States without sponsorship.', 'US')") !== ''
  && H("return workAuthNeeded('Must be located in the Eastern or Central Timezone.', 'US')") !== ''
  && H("return workAuthNeeded('Candidates must reside in the US.', 'US')") !== ''
  && H("return workAuthNeeded('We are a remote-first team across the U.S. and Canada. 2+ years in RevOps.', 'US')") === '',
  'US work authorisation, US residence or a US time zone in the text is found; a team spread across the US is not');
ok(H("return marketInfo('GTM Engineer ; As our GTM Engineer you will... Remote; Travel 1-2 times a year', false, { guessPlace: false })").market === 'Remote',
  'text that is not a location never makes up a place ("GTM Engineer As only")');
ok(H("return [yearsIn('Required Qualifications 6+ years in software engineering').n, yearsIn('minimum of four years').n, yearsIn('for over 20 years we have... 2-3 years of experience').n, yearsIn('a 3-year contract').n].join()") === '6,4,2,0',
  'years read however they are worded (6+ years in..., minimum of four years); a company age or a 3-year contract is not years asked');
ok(H(`return [yearsIn('Data engineering can\u2019t keep up. Maia fixes that by combining 15 years of data expertise with agentic AI to eliminate the manual work.').n,
  yearsIn('What you will do • Own outreach • 3+ years in B2B sales • CRM skills').n, yearsIn("Ideally 2 years' SaaS experience.").n,
  yearsIn('Our platform brings 20 years of payments know-how to banks. You have 1-2 years of experience in analytics.').n,
  yearsIn('We are a team of 10 years combined in hospitality, now growing fast.').n].join()`) === '0,3,2,1,0',
  'score-v16: only years asked of you count ("combining 15 years of data expertise" is company copy); a bare bullet such as "3+ years in B2B sales" still counts');
{ const am = mi('San Francisco ; Seattle; Remote-California; Remote - Arizona; Salt Lake City; Remote - Nevada; San Diego', true);
  ok(am.market === 'Other' && am.note === 'Needs US residence: limited to San Francisco, Seattle, California and 4 more.', `score-v16: a list of places is written as the posting gives it (${am.note})`);
  const ca = mi('Remote - Toronto; Vancouver; Montreal; Calgary', true);
  ok(ca.market === 'Other' && ca.note === 'Limited to Toronto, Vancouver, Montreal and 1 more: check you can work from Pakistan.', `a non-US list of places stays Other with the note (${ca.note})`); }
ok(H("return [contactRegionWhy('Sales Development Manager, AMER', 'Remote', ''), contactRegionWhy('Sales Development Manager, AMER', 'Remote', '', 'Business Development Representative (Americas) Remote'), contactRegionWhy('Head of Sales, EMEA', 'Remote', '', 'BDR (Americas)')].map(x => x ? 'no' : 'ok').join()") === 'no,ok,no',
  'score-v16: an AMER contact suits a role whose title names the Americas; not a plain Remote role, and not an EMEA contact for it');
ok(mi('AU: Melbourne', true).market === 'Other' && /Australia/.test(mi('AU: Melbourne', true).note), 'a remote Australian role is Other, noting Australia');
ok(mi('Europe; Brazil; Ireland', true).market === 'Ireland', 'a named market in the location wins (Ireland)');
ok(mi('Remote (EMEA)', true).market === 'Remote' && mi('Remote, Full time', true).market === 'Remote' && mi('Remote - Anywhere', true).market === 'Remote', 'EMEA, anywhere and plain remote stay Remote');
ok(mi('Remote - Brazil', true).market === 'Other' && /Pakistan/.test(mi('Remote - Brazil', true).note), 'remote in a country outside the markets is Other ("check you can work from Pakistan")');
ok(mi('Dubai, UAE', false).market === 'UAE' && mi('Berlin, Germany', false).market === '', 'office roles: a market, or no market');
ok(C.pipeline_values.markets.includes('Other') || /anything else = Other/.test(read('config.js')), 'Other is a Market value (after Remote in priority)');
ok(H("return [{market:'Other'},{market:'UK'},{market:'Remote'}].sort(byContactPriority).map(r => r.market).join(',')").endsWith('Other'), 'Hunter credits and drafts go to in-market roles first: Other sorts last');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
