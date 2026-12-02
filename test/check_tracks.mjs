// Checks the tracks decided in code (score-v6, score-v7, score-v8): the title keywords of BA, GTM, STRAT, SALES and PRODUCT, the title
// exclusions, which companies get SALES roles (Track Fit GTM, SALES or Multiple), the CV Version (each track its own master) and proof point
// for SALES, and that the search fallback still makes one search. Runs the real Filter Postings node on
// fictional postings. Usage: node test/check_tracks.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-07', toMillis: () => Date.now() };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
C.discovery.weekly_day = null;   // score-v23: every search, whatever the day (the daily/weekly split is checked in check_c2.mjs)
const helpers = read('_helpers.js');
const H = body => new Function('$', helpers + '\n' + body)(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const track = (title, prefer) => H(`const t = trackFromText(${JSON.stringify(title)}, '', ${JSON.stringify(prefer || Object.keys(C.tracks))}); return t ? t.track : ''`);

// 1. The new keywords, one title each
const expect = {
  BA: ['Risk Analyst', 'Senior Marketing Analyst', 'Commercial Analyst', 'Pricing Analyst', 'Insights Analyst', 'Commercial Finance Analyst', 'Commercial Finance Executive'],
  GTM: ['GTM Operations Analyst', 'Growth Operations Associate', 'Commercial Operations Specialist', 'CRM Analyst', 'Partnerships Associate'],
  STRAT: ['Business Operations Analyst', 'Strategy & Operations Associate', 'Strategy and Operations Lead', 'BizOps Associate'],
  SALES: ['Account Manager I', 'Key Account Manager', 'Corporate Account Manager', 'Account Executive', 'Account Management Specialist', 'Business Development Manager',
    'SaaS Sales Associate', 'Tech Sales Executive']
};
for (const [t, titles] of Object.entries(expect)) {
  const wrong = titles.filter(x => track(x, [t]) !== t);
  ok(!wrong.length, `${t}: ${titles.length} titles match the track${wrong.length ? ' (not: ' + wrong.join(', ') + ')' : ''}`);
}
ok(C.tracks.BA.includes('commercial analyst') && C.tracks.BA.includes('pricing analyst') && C.tracks.BA.includes('commercial finance'), 'BA keeps commercial analyst and pricing analyst, and has commercial finance');
ok(['Commercial Finance Analyst', 'Commercial Finance Executive'].every(x => track(x) === 'BA'), 'Commercial Finance Analyst and Executive are BA with every track checked (not SALES or GTM)');
ok(H("return seniorityPoints('Commercial Finance Executive', NaN, 25).points") === 25, 'Commercial Finance Executive, no years stated: full 25 seniority points');
ok(!C.tracks.STRAT.includes('chief of staff') && track('Chief of Staff', ['STRAT']) === '', 'STRAT: "chief of staff" is not a track keyword');
ok(C.track_names.STRAT === 'Strategy & Operations' && C.track_names.SALES, 'STRAT is described as "Strategy & Operations" (the value stays STRAT); SALES has a name for drafts');
ok(track('Software Engineer') === '' && track('International Account Executive', ['SALES']) === 'SALES', 'no keyword, no track; whole words only');

// 2. Exclusions from every track (whole words)
const excluded = ['Graduate Program - Data', 'Graduate Programme (Sales)', 'Mirage Builders Program - Data', 'Merchant Acquisition Intern', 'Analytics Internship', 'Trainee Account Manager'];
ok(excluded.every(t => H(`return excludedTitle(${JSON.stringify(t)})`)), 'excluded: graduate program(me), builders program, intern, internship, trainee');
ok(!H("return excludedTitle('International Sales Executive')") && !H("return excludedTitle('Internal Audit Analyst')"), '"International" and "Internal" are not "intern"');
ok(['Agency Business development leader and Agentic AI', 'Team Leader - Sales Operations', 'Practice Leader, Data'].every(t => H(`return excludedTitle(${JSON.stringify(t)})`)) && !H("return excludedTitle('Revenue Operations Analyst')"), 'score-v30: "leader" titles are held before scoring, like head and director');

// 3. Which tracks a company's Track Fit brings: SALES only with GTM, SALES or Multiple
const fit = f => H(`return tracksForFit(${JSON.stringify(f)}).join()`);
ok(fit('GTM') === 'GTM,SALES' && fit('SALES') === 'SALES' && fit('Multiple') === 'BA,GTM,STRAT,PRODUCT,SALES' && fit('') === 'BA,GTM,STRAT,PRODUCT,SALES', 'Track Fit GTM, SALES, Multiple or empty: SALES roles are checked');
ok(fit('BA') === 'BA' && fit('STRAT') === 'STRAT' && fit('BA/STRAT') === 'BA,STRAT', 'Track Fit BA or STRAT: no SALES roles');

// 4. The real Filter Postings node: a GTM company keeps sales titles and drops the excluded ones; a BA company does not take sales titles
const filter = read('filter_postings.js').replace('//@helpers', helpers);
const post = (title, i) => ({ job_id: 'x:' + i, title, url: 'https://jobs.example/' + i, location: 'Dubai, United Arab Emirates', remote: false,
  posted_ms: Date.now() - 86400000, date_trusted: true, date_source: 'board', description: 'A role in Dubai.' });
const runFilter = (tracks, titles) => new Function('$input', '$', filter)(one({ company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks, holds: [],
  postings: titles.map(post), tracked_links: [], tracked_roles: [], held_links: [] }), n => one(n === 'Config' ? C : {}))[0].json;
const gtmCo = runFilter(['GTM', 'SALES'], ['Account Manager I', 'Account Manager Intern', 'Mirage Builders Program - Data', 'Software Engineer']);
ok(gtmCo.postings.map(p => p.title + '/' + p.track).join() === 'Account Manager I/SALES' && gtmCo.filter_counts.excluded_title === 1 && gtmCo.filter_counts.off_track === 2,
  'GTM company: Account Manager kept as SALES; Account Manager Intern dropped as excluded; builders program and engineer off-track');
const baCo = runFilter(['BA'], ['Account Manager I', 'Risk Analyst']);
ok(baCo.postings.map(p => p.title + '/' + p.track).join() === 'Risk Analyst/BA', 'BA company: Risk Analyst kept as BA; Account Manager not checked');

// 5. SALES uses the GTM master CV and proof point
ok(H("return cvMaster('SALES') + cvMaster('BA')") === 'SALESBA' && H("return proofFor('SALES')") === C.fallback_proof.SALES && C.fallback_proof.SALES !== C.fallback_proof.GTM, 'SALES: its own master CV (CV Version SALES for Tier B) and its own proof point');
const bro = read('build_run_output.js');
ok(/cvMaster\(r\.track, r\.role\)/.test(bro), 'Build Run Output writes CV Version through cvMaster');

// 6. The search fallback: still one search, with words from each of the company's tracks
const pj = read('parse_jobs.js');
ok(/picked\.length < 8/.test(pj) && (pj.match(/purpose: 'fallback'/g) || []).length === 1, 'search fallback: one search, at most 8 keywords taken in turn from each track');
ok(C.discovery.searches.length === 5 || C.discovery.searches.every(s => !s.keywords.some(k => /account manager|sales executive/i.test(k))), 'discovery searches unchanged (no SALES searches added)');

// 7. Languages (score-v6): required = held, naming the language; preferred = kept with a note, after English-only roles
const lc7 = t => JSON.parse(H(`return JSON.stringify(languageCheck(${JSON.stringify(t)}))`));
const req = t => lc7(t).required.map(x => x.language).join(), pref = t => lc7(t).preferred.map(x => x.language).join();
ok(req('Fluent Arabic is required for this role.') === 'Arabic' && req('You must speak French.') === 'French' && req('Native German speaker.') === 'German' && req('SDR (Arabic speaker)') === 'Arabic',
  'required: "Fluent Arabic is required", "must speak French", "native German speaker", "Arabic speaker" in the title');
ok(pref('Arabic is a plus.') === 'Arabic' && pref('French preferred.') === 'French' && pref('Knowledge of Dutch is nice to have.') === 'Dutch' && pref('Fluent English required, Arabic preferred.') === 'Arabic' && req('Fluent English required, Arabic preferred.') === '',
  'preferred: "a plus", "preferred", "nice to have"; "Fluent English required, Arabic preferred" is a preference only');
ok(req('Fluent English and Urdu required.') === '' && req('We serve Arabic-speaking markets across the GCC.') === '' && pref('We serve Arabic-speaking markets.') === '',
  'English and Urdu are never flagged; a bare mention ("Arabic-speaking markets") is neither');
ok(H("return langNote(['Arabic'])") === 'Arabic preferred, not required.' && H("return langNote(['Arabic','French'])") === 'Arabic and French preferred, not required.', 'Notes: "<Language> preferred, not required."');
const runFilterD = posts => new Function('$input', '$', filter)(one({ company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA'], holds: [],
  postings: posts.map(([title, d], i) => ({ ...post(title, i), description: d })), tracked_links: [], tracked_roles: [], held_links: [] }), n => one(n === 'Config' ? C : {}))[0].json;
const lf = runFilterD([['Risk Analyst', 'Fluent Arabic is required for this role.'], ['Data Analyst', 'SQL and Python. Arabic is a plus.'], ['Business Analyst', 'SQL and Excel.']]);
const lhold = lf.holds.find(h => h.role === 'Risk Analyst');
ok(lhold && lhold.stage === 'eligibility' && /language: Arabic required \("Fluent Arabic is required for this role"\)/.test(lhold.reason), 'Filter: required Arabic is held at eligibility and the reason names Arabic');
const da = lf.postings.find(p => p.title === 'Data Analyst'), ba = lf.postings.find(p => p.title === 'Business Analyst');
{ const day = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  const fs1 = new Function('$input', '$', filter)(one({ company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA'], holds: [], tracked_links: [], tracked_roles: [], held_links: [],
    postings: [{ ...post('Business Analyst', 7), description: 'SQL and Excel.', posted_ms: Date.parse(day + 'T00:00:00Z'), date_source: `first seen by the daily board check (${day})`, date_trusted: true, first_seen: true }] }), n => one(n === 'Config' ? C : {}))[0].json;
  ok((fs1.postings[0] || {}).location_note === `Date = first seen by agent (${day}).`, 'score-v20: a role dated by the day the board check first saw it says "Date = first seen by agent (<date>)" in Notes'); }
ok(da && da.lang_note === 'Arabic preferred, not required.' && da.lang_pref.join() === 'Arabic' && ba && !ba.lang_pref.length, 'Filter: "Arabic is a plus" kept with the note; an English-only role has none');
const order = [{ tier: 'A', lang_pref: 1, market_rank: 0, age_days: 0, fit_score: 100, job_id: 'a' }, { tier: 'A', lang_pref: 0, market_rank: 5, age_days: 9, fit_score: 70, job_id: 'b' },
  { tier: 'B', lang_pref: 0, market_rank: 0, age_days: 0, fit_score: 90, job_id: 'c' }];
ok(H(`return ${JSON.stringify(order.map(o => ({ ...o, fit_score: 80 })))}.sort(byContactPriority).map(x => x.job_id).join()`) === 'b,a,c', 'within a tier and the same fit, the English-only role comes first (drafts and Hunter lookups); tiers still come first');
ok(/a\.lang_pref \|\| 0\) - \(b\.lang_pref/.test(helpers.match(/const byRolePriority[^;]+;/)[0]) && /rank = byRolePriority/.test(read('build_run_output.js')), 'Pipeline rows use the same order');
// the model's language flag: preferred is not a blocker; required names the language; a language you speak is ignored
const gates = read('score_gates.js').replace('//@helpers', helpers);
const sg = flags => { const st = { company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA'], linkedin_name: 'Mirage Pay', startup: false, holds: [], stats: { llm_calls: 0 },
    postings: [{ job_id: 'mp:9', title: 'Business Analyst', description: 'SQL. 2 years of experience.', url: 'https://jobs.example/9', job_market: 'UAE', market_rank: 0, track: 'BA', posted_date: '2026-11-07', age_days: 0, date_source: 'board' }],
    candidates: [], links: {}, searches_run: [], llm_ok: true, llm_attempts: 1, llm_started_ms: Date.now(), llm_model_used: 'test',
    llm_response: { choices: [{ message: { content: JSON.stringify({ postings: [{ job_id: 'mp:9', fit_score: 100, fit_reason: 'x', missing_info: [], contacts: [], eligibility_flags: flags,
      criteria: { track_match: { points: 30, evidence: 'e' }, seniority_fit: { points: 25, evidence: 'e' }, skills_overlap: { points: 25, evidence: 'e' }, domain_relevance: { points: 20, evidence: 'e' } } }] }) } }] } };
  return new Function('$input', '$', gates)(one(st), n => one(n === 'Config' ? C : {}))[0].json; };
const g1 = sg([{ type: 'language', quote: 'Fluency in French is required', years: 0 }]), g2 = sg([{ type: 'language', quote: 'Arabic is a plus', years: 0 }]), g3 = sg([{ type: 'language', quote: 'Fluent English required', years: 0 }]);
ok(/language: French required \("Fluency in French is required"\)/.test((g1.holds.find(h => h.stage === 'eligibility') || {}).reason || ''), "model's flag, required: held, the reason names French");
const r2 = g2.roles_out.find(r => r.job_id === 'mp:9');
ok(r2 && r2.lang_note === 'Arabic preferred, not required.' && r2.lang_pref === 1 && !g2.holds.some(h => h.stage === 'eligibility'), "model's flag, preferred: kept, with the note");
ok(g3.roles_out.some(r => r.job_id === 'mp:9') && !g3.holds.some(h => h.stage === 'eligibility'), "model's flag for English (a language you speak): ignored");

// 8. PRODUCT (score-v7)
const prodTitles = ['Associate Product Manager', 'APM, Payments', 'Junior Product Manager', 'Product Manager', 'Product Analyst', 'Product Associate'];
ok(prodTitles.every(t => track(t, ['PRODUCT']) === 'PRODUCT'), 'PRODUCT: associate product manager, APM, junior product manager, product manager, product analyst, product associate');
ok(fit('PRODUCT') === 'PRODUCT' && !fit('BA').includes('PRODUCT') && !fit('GTM').includes('PRODUCT') && !fit('STRAT').includes('PRODUCT') && fit('Multiple').includes('PRODUCT'),
  'PRODUCT roles are checked only at companies whose Track Fit is PRODUCT or Multiple');
ok(track('Product Analyst', ['BA']) === 'BA' && track('Product Analyst', H("return tracksForFit('Multiple')")) === 'PRODUCT' && track('Product Analyst') === 'PRODUCT',
  'Product Analyst: BA at a BA company, PRODUCT where PRODUCT is checked');
const multiCo = runFilter(H("return tracksForFit('Multiple')"), ['Product Analyst', 'Senior Product Manager', 'Associate Product Manager Programme 2027', 'APM Program', 'Graduate Programme - Business Analyst']);
ok(multiCo.postings.map(p => p.title + '/' + p.track).join() === 'Product Analyst/PRODUCT,Associate Product Manager Programme 2027/PRODUCT,APM Program/PRODUCT'
  && multiCo.filter_counts.excluded_title === 1 && multiCo.holds.some(h => h.role === 'Senior Product Manager' && /^Senior product title: you target 0-3 years\./.test(h.reason)),
  'Multiple company: product titles kept as PRODUCT; an APM programme is kept, a graduate programme is not; Senior Product Manager held (score-v8)');
ok(H("return [excludedTitle('Associate Product Manager Program'), excludedTitle('APM Programme'), excludedTitle('Graduate Programme - Analyst')].join('|')") === '||graduate programme',
  'exclusion exception: "associate product manager" or "APM" keeps a program or programme title');
ok(H("return [cvMaster('PRODUCT', 'Senior Product Manager'), cvMaster('PRODUCT', 'Product Analyst'), cvMaster('PRODUCT', 'APM'), cvMaster('PRODUCT')].join()") === 'PRODUCT,BA,PRODUCT,PRODUCT'
  && H("return proofFor('PRODUCT')") === C.fallback_proof.PRODUCT && C.fallback_proof.PRODUCT !== C.fallback_proof.STRAT, 'PRODUCT: CV Version PRODUCT for product manager titles, BA for product analyst; its own proof point');
const sp7 = (t, y) => JSON.parse(H(`return JSON.stringify(seniorityPoints(${JSON.stringify(t)}, ${y}, 25))`));
ok(sp7('Product Manager', NaN).points === 10 && sp7('Product Manager', NaN).note === 'Product title, years not stated: check the level.' && !sp7('Product Manager', NaN).cap_b,
  'Product Manager, no years stated: 10 points, Notes "Product title, years not stated: check the level"');
ok(['Associate Product Manager', 'Junior Product Manager', 'Product Analyst', 'Product Associate', 'APM'].every(t => sp7(t, NaN).points === 25 && sp7(t, NaN).note === 'Years not stated.'),
  'associate or junior product titles, no years stated: 25, "Years not stated"');
ok(sp7('Product Manager', 2).points === 25 && sp7('Product Manager', 4).points === 0, 'Product Manager with years stated: 0 to 3 passes (25), more than 3 is 0 (and held)');
ok(sp7('Senior Product Manager', NaN).points === 10 && sp7('Senior Product Manager', NaN).cap_b === true && sp7('Senior Product Manager', NaN).note === 'Senior title, years not stated: check the level.',
  'Senior Product Manager, no years stated: 10, the senior note, Tier B at most');
ok(C.track_names.PRODUCT && C.track_scoring.PRODUCT && C.contact_functions.PRODUCT && C.persona_ladder.PRODUCT && C.hunter_domain_search.departments.PRODUCT,
  'PRODUCT has a name, scoring guidance, contact functions, a persona ladder and Hunter departments');

// 9. Favoured sectors (score-v7): priority order, contact drafts and Hunter budget, not the fit score
const fav = x => H(`return favouredSector(${JSON.stringify(x)})`);
ok(fav('E-commerce SaaS') && fav('Food tech') === 'tech' && fav('Fintech') === 'fintech' && fav('HR tech SaaS') && fav('ecommerce') === 'e-commerce' && fav('Payments') && fav('AI SaaS'),
  'favoured: SaaS, tech, fintech, HR tech, e-commerce (with or without the hyphen), payments, AI');
ok(fav('Venture builder') === '' && fav('Risk analytics') === '' && fav('') === '' && fav('Retail') === '' && fav('Taiwan') === '', 'not favoured: venture builder, risk analytics, empty, whole words only ("AI" is not in "Taiwan")');
const cands = [
  { job_id: 'a', tier: 'A', favoured: 0, market_rank: 0, age_days: 0, fit_score: 95 },
  { job_id: 'b', tier: 'A', favoured: 1, market_rank: 5, age_days: 9, fit_score: 72 },
  { job_id: 'c', tier: 'B', favoured: 1, market_rank: 0, age_days: 0, fit_score: 69 },
  { job_id: 'd', tier: 'A', favoured: 1, market_rank: 1, age_days: 1, fit_score: 70, lang_pref: 1 }];
ok(H(`return ${JSON.stringify(cands.map(c => ({ ...c, fit_score: 70 })))}.sort(byContactPriority).map(c => c.job_id).join()`) === 'b,d,a,c'
  && H(`return ${JSON.stringify(cands)}.sort(byContactPriority).map(c => c.job_id).join()`) === 'b,d,a,c',
  'priority (score-v18): tier, then a tech company (favoured sector) ahead of a better fit, then track, then fit; then English-only and market; Tier B after Tier A');
ok(/b\.favoured \|\| 0\) - \(a\.favoured/.test(helpers.match(/const byRolePriority[^;]+;/)[0]) && /rank = byRolePriority/.test(bro) && /b\.favoured \|\| 0\) - \(a\.favoured/.test(read('hunter_pick.js')) && /b\.favoured \|\| 0\) - \(a\.favoured/.test(read('intake.js')),
  'favoured sector also orders Pipeline rows, the Hunter backup search and the companies taken each run');
ok(/favoured: favouredSector\(cellOf\(r, 'Sector'\)\)/.test(read('intake.js')) && /favoured: s\.favoured \? 1 : 0/.test(read('score_gates.js')), 'the Sector column is read and carried to every role');

// 10. Google listing pages are ignored, not held (score-v7)
const lp = (t, l) => H(`return listingPage(${JSON.stringify(t)}, ${JSON.stringify(l)})`);
ok(lp('Sales account manager customer success jobs', 'https://ae.indeed.example/q-sales-account-manager-customer-success-jobs.html')
  && lp('Key Account Manager with 5 - Jobs in Saudi Arabia', 'https://www.gulfjobs.example/job/key-account-manager-69581260')
  && lp('Mirage Pay Jobs in Saudi Arabia - 6 Vacancies Nov 2026', 'https://www.board.example/mirage-pay-jobs-in-saudi-arabia')
  && lp('Careers at Mirage Pay', 'https://miragepay.example/careers') && lp('Jobs at Mirage Pay', 'https://miragepay.example/team') && lp('120 Account Manager jobs in Dubai', 'https://board.example/x'),
  'listing pages: "... jobs", "Jobs in ...", "6 Vacancies", "Careers at ...", "Jobs at ...", "120 ... jobs", search links');
ok(!lp('Key Account Manager', 'https://jobs.board.example/ar/jobs/91737609') && !lp('Senior Account Executive', 'https://boards.greenhouse.io/x/jobs/123')
  && !lp('Career Coach', 'https://x.example/jobs/1') && !lp('Sales Executive job in Dubai', 'https://www.bayt.com/en/uae/jobs/sales-executive-123/'),
  'single postings kept: a plain title, "Career Coach", "Sales Executive job in Dubai"');
ok(/if \(listingPage\(o\.title, link\)\) \{ listing\+\+; return; \}/.test(read('parse_serper_jobs.js')) && /listingPage\(o\.title, link\)\) \{ dropped\.listing_page\+\+; continue; \}/.test(read('discovery_collect.js')),
  'the search fallback and discovery skip listing pages before any "check yourself" hold');

// 11. Discovery tilted towards tech companies, same number of searches, within 32 words
const disc = cfg => new Function('$input', '$', read('discovery_build.js').replace('//@helpers', helpers))(one({}), n => one(n === 'Config' ? cfg : {})).map(i => i.json);
const withTilt = disc(C), noTilt = disc({ ...C, discovery: { ...C.discovery, tech_tilt_words: [] } });
const wc = q => q.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean).length;
ok(withTilt.length === noTilt.length && withTilt.every(x => wc(x.q) <= 32) && withTilt.every(x => /\((SaaS|SaaS OR fintech[^)]*)\)$/.test(x.q) || wc(x.q) >= 31),
  `discovery: ${withTilt.length} searches with or without the tilt; the tech words are added wherever they fit, every query within 32 words (longest ${Math.max(...withTilt.map(x => wc(x.q)))})`);

// 12. score-v8: keywords ignore brackets and punctuation; new keywords; senior holds; one active role per company
ok(track('Risk (Data) Analyst', ['BA']) === 'BA' && H("return [hasKw('Risk (Data) Analyst', 'risk analyst'), hasKw('Risk (Data) Analyst', 'risk data analyst'), hasKw('Strategy & Program Manager', 'strategy and program'), hasKw(\"Founder's Office Associate\", 'founders office'), hasKw('Analyst, Risk', 'risk analyst')].join()") === 'true,true,true,true,false',
  '"Risk (Data) Analyst" matches risk analyst and risk data analyst; "&" reads as "and"; apostrophes ignored; word order still counts');
const v8 = { SALES: ['Account Management Specialist', 'Account Manager', 'Business Development Manager'],
  STRAT: ['Strategy and Program Manager', 'Strategy & Program Associate', 'Business Operations Associate', 'Strategy Associate'],
  BA: ['Pricing Analyst', 'Enterprise Pricing Manager (EMEA)', 'Pricing Associate'] };
for (const [t, titles] of Object.entries(v8)) { const wrong = titles.filter(x => track(x, [t]) !== t); ok(!wrong.length, `score-v8 ${t}: ${titles.join(', ')}${wrong.length ? ' (not: ' + wrong.join(', ') + ')' : ''}`); }
ok(track('Product Operations Manager', ['STRAT', 'PRODUCT']) === 'PRODUCT' && track('Product Operations Manager', ['STRAT']) === 'STRAT', 'product operations: PRODUCT where PRODUCT is checked, STRAT elsewhere');
ok(['FP&A Manager', 'Senior Analyst, Vendor Management', 'Regional CRM Manager', 'Customer Onboarding Manager'].every(x => track(x) === ''), 'not added: FP&A, vendor management, CRM manager, onboarding manager');
const held = (t, tr) => H(`return seniorHold(${JSON.stringify(t)}, ${JSON.stringify(tr)})`);
const allT = Object.keys(C.tracks);
ok(['Senior Product Manager', 'Lead Product Manager', 'Principal Product Manager', 'Staff Product Manager', 'Head of Product', 'Director, Product Management', 'Group Product Manager', 'Senior Product Operations Manager', 'Product Lead']
  .every(t => held(t, allT) === 'Senior product title: you target 0-3 years'), 'held before scoring: senior, lead, principal, staff, head of, director and group product titles');
ok(['Associate Product Manager', 'APM', 'Junior Product Manager', 'Product Analyst', 'Senior Product Analyst', 'Product Associate', 'Product Manager', 'Senior Associate Product Manager'].every(t => held(t, allT) === ''),
  'never held: associate, APM, junior and product analyst titles (and a plain Product Manager)');
ok(held('Senior Product Manager', ['BA']) === '' && held('Lead Account Manager', ['SALES']) === 'Lead account manager title: you target 0-3 years' && held('Account Manager Lead', ['SALES']) && !held('Account Manager', ['SALES']) && !held('Key Account Manager', ['SALES'])
  && !held('Senior Account Manager', ['SALES']) && !held('Sr. Account Manager', ['SALES']),
  'a senior product title is held only where PRODUCT is checked; lead account managers are held; senior and sr account managers go through the years rule (score-v18)');
// one active role: the filter holds every matching role at a company with an active row (and does not hold one twice)
const runFilterA = (extra, titles) => new Function('$input', '$', filter)(one({ company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA'], holds: [],
  postings: titles.map(post), tracked_links: [], tracked_roles: [], held_links: [], ...extra }), n => one(n === 'Config' ? C : {}))[0].json;
const fa = runFilterA({ active_rows: [{ id: '9', role: 'Data Analyst' }], active_limit: 1, held_links: ['https://jobs.example/1'] }, ['Risk Analyst', 'Business Analyst', 'Software Engineer']);
ok(!fa.postings.length && fa.holds.length === 1 && fa.holds[0].reason === 'Another role at Mirage Pay is active (Pipeline ID 9). https://jobs.example/0' && fa.holds[0].job_link === 'https://jobs.example/0' && fa.filter_counts.another_active === 2,
  'company with an active role: matching roles held "Another role at <company> is active (Pipeline ID 9)" with the link; one already in Holds is not held again');
const fd = runFilterA({ active_rows: [{ id: '9' }], active_limit: 2 }, ['Risk Analyst']);
ok(fd.postings.length === 1, 'a dream target (limit 2) with one active role still takes a new role');
const old = { ...post('Risk Analyst', 0), posted_ms: Date.now() - 40 * 86400000 };
const rv = n => new Function('$input', '$', filter)(one({ company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA'], holds: [], postings: [old], tracked_links: [], tracked_roles: [], held_links: [], pinned_only: true, ...n }), x => one(x === 'Config' ? C : {}))[0].json;
const rvBack = rv({ revive_links: ['https://jobs.example/0'] });
ok(rvBack.postings.length === 0 && rvBack.holds.some(h => /^Too old \(posted /.test(h.reason)) && rv({}).postings.length === 0,
  'a held role coming back is checked for freshness like any other (score-v11): 40 days old = held "Too old (posted <date>)"');
const fresh = { ...post('Risk Analyst', 0), posted_ms: Date.now() - 2 * 86400000 };
ok(new Function('$input', '$', filter)(one({ company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA'], holds: [], postings: [fresh], tracked_links: [], tracked_roles: [], held_links: [], pinned_only: true, revive_links: ['https://jobs.example/0'] }), x => one(x === 'Config' ? C : {}))[0].json.postings.length === 1,
  'a held role 2 days old comes back once the company has room');
const dreamC = { ...C, dream_targets: ['Mirage Pay (UK)', 'Oryx'] };
const HD = body => new Function('$', helpers + '\n' + body)(n => one(n === 'Config' ? dreamC : {}));
ok(HD("return [activeLimit('Mirage Pay'), activeLimit('mirage pay (uk)'), activeLimit('Oryx Data'), activeLimit('Falcon')].join()") === '2,2,1,1' && H("return activeLimit('Mirage Pay')") === 1,
  'dream targets (from private notes) may have 2 active roles; others 1; names match ignoring case and brackets');
ok(H("return [isActiveStatus('Shortlisted'), isActiveStatus('Outreach Sent'), isActiveStatus('Interview 1'), isActiveStatus('Rejected'), isActiveStatus('ghosted'), isActiveStatus('Withdrawn')].join()") === 'true,true,true,false,false,false',
  'active: any Status but Rejected, Ghosted or Withdrawn');
// score gates: of the roles that pass, the best is kept; the others are held naming the kept role's (new) Pipeline ID
const crit = (sk, dm) => ({ track_match: { points: 30, evidence: 'e' }, seniority_fit: { points: 25, evidence: 'e' }, skills_overlap: { points: sk, evidence: 'e' }, domain_relevance: { points: dm, evidence: 'e' } });
const sg8 = (extra, cfg = C) => { const ps = [['g:1', 'Business Analyst', 20, 15], ['g:2', 'Risk Analyst', 25, 20], ['g:3', 'Sales Executive', 25, 20]];
  const st = { company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA', 'SALES'], linkedin_name: 'Mirage Pay', holds: [], stats: { llm_calls: 0 }, held_links: [],
    postings: ps.map(([id, t], i) => ({ job_id: id, title: t, description: 'SQL. 2 years of experience.', url: 'https://jobs.example/g' + i, job_market: 'UAE', market_rank: 0, track: '', posted_date: '2026-11-07', age_days: 0, date_source: 'board' })),
    candidates: [], links: {}, searches_run: [], llm_ok: true, llm_attempts: 1, llm_started_ms: Date.now(), llm_model_used: 'test', ...extra,
    llm_response: { choices: [{ message: { content: JSON.stringify({ postings: ps.map(([id, , sk, dm]) => ({ job_id: id, fit_score: '', fit_reason: 'x', missing_info: [], contacts: [], eligibility_flags: [], criteria: crit(sk, dm) })) }) } }] } };
  return new Function('$input', '$', gates)(one(st), n => one(n === 'Config' ? cfg : {}))[0].json; };
const v1 = sg8({});
const gh = v1.holds.filter(h => /^Another role at/.test(h.reason));
ok(v1.roles_out.map(r => r.role).join() === 'Risk Analyst' && gh.length === 2 && gh.every(h => /^Another role at Mirage Pay is active \(Pipeline ID #NEW#\)\. This one: Tier [AB], fit \d+\. https:/.test(h.reason) && h._active_links[0] === 'https://jobs.example/g1')
  && v1.tier_a + v1.tier_b === 1 && v1.held_for_active === 2,
  'two roles tie at 100 (Risk Analyst, Sales Executive): the BA one is kept (own master CV); the others are held with the kept role\'s Pipeline ID to fill in');
const v2 = sg8({ active_rows: [{ id: '9' }], active_limit: 2 });
ok(v2.roles_out.length === 1 && v2.holds.filter(h => /Pipeline ID 9 and #NEW#/.test(h.reason)).length === 2, 'a dream target with one active role keeps one more, and the held ones name both IDs');
const bro2 = read('build_run_output.js');
ok(/replace\(\/#NEW#\/g, \(\) => \(l => idByLink\.get\(l\)[^]*?\(_active_links\[i\+\+\]\)/.test(bro2), 'Build Run Output fills in the kept role\'s Pipeline ID and drops the helper field');
// NaukriGulf postings: "-jobs-in-" in the link with a job ID is one posting
ok(!lp('Business Analyst - Fintech', 'https://www.naukrigulf.com/business-analyst-jobs-in-dubai-uae-in-mirage-pay-3-to-6-years-n-cd-10000000-jid-061125500123')
  && lp('Business Analyst', 'https://www.board.example/business-analyst-jobs-in-dubai') && lp('Business Analyst', 'https://www.board.example/jobs/search?q=analyst'),
  'a link with a job ID ("-jid-061125500123") is a posting; "-jobs-in-" or a search link without one is still a listing page');

// 13. score-v9: discovery searches the public boards the agent reads (not LinkedIn), past month; the board's date decides
const discAll = disc({ ...C, today: '2027-02-01' });
ok(withTilt.length === 12 && withTilt.every(x => !/linkedin/i.test(x.q) && x.tbs === 'qdr:m')
  && withTilt.filter(x => C.discovery.ats_sites.every(st => x.q.includes('site:' + st))).length === 8 && discAll.length === 12,
  `discovery: ${withTilt.length} searches (UK included now that the sponsor check gates it), none on LinkedIn; one per market on ${C.discovery.ats_sites.length} board sites; past month`);
ok(withTilt.every(x => wc(x.q) <= 32), 'discovery queries with the board sites still fit in 32 words');
const bp = u => H(`return JSON.stringify(boardPostingId(${JSON.stringify(u)}))`);
ok(bp('https://job-boards.greenhouse.io/wadipay/jobs/4099990011') === '["greenhouse","4099990011"]' && bp('https://jobs.ashbyhq.com/duneledger.com/6c1f2d3e-aaaa-4bbb-8ccc-123456789abc') === '["ashby","6c1f2d3e-aaaa-4bbb-8ccc-123456789abc"]'
  && bp('https://jobs.lever.co/zopa/0b9f1a2c-1111-4222-8333-444455556666') === '["lever","0b9f1a2c-1111-4222-8333-444455556666"]' && bp('https://apply.workable.com/nuvei/j/AB12CD34EF/') === '["workable","ab12cd34ef"]'
  && bp('https://job-boards.greenhouse.io/wadipay') === 'null' && bp('https://www.linkedin.com/jobs/view/4099990001') === 'null',
  'boardPostingId: a single job on Greenhouse, Ashby, Lever or Workable; a board front page or LinkedIn is not one');
const collect = items => new Function('$input', '$', read('discovery_collect.js').replace('//@helpers', helpers))({ all: () => items.map(j => ({ json: j })) },
  n => n === 'Build Discovery Searches' ? { all: () => items.map(() => ({ json: { market: 'UAE', q: 'x' } })) } : one(n === 'Config' ? C : {}))[0].json;
const col = collect([{ organic: [
  { title: 'Business Analyst - Wadi Pay', link: 'https://job-boards.greenhouse.io/wadipay/jobs/4099990011' },
  { title: 'Jobs at Wadi Pay', link: 'https://job-boards.greenhouse.io/wadipay' },
  { title: 'Wadi Pay hiring Business Analyst | LinkedIn', link: 'https://ae.linkedin.com/jobs/view/business-analyst-at-wadi-pay-4099990001' },
  { title: 'Business Analyst - Palm Analytics', link: 'https://jobs.ashbyhq.com/palm/6c1f2d3e-aaaa-4bbb-8ccc-123456789abc' } ] }]);
ok(col.results.map(r => r.link).join() === 'https://job-boards.greenhouse.io/wadipay/jobs/4099990011,https://jobs.ashbyhq.com/palm/6c1f2d3e-aaaa-4bbb-8ccc-123456789abc',
  'discovery keeps single board postings; drops board front pages and every LinkedIn result');
const pj9 = read('parse_jobs.js'), bjr = read('build_job_requests.js');
ok(/const byId = bid && postings\.find/.test(pj9) && /no longer lists it \(closed, or a different board name\)\. Google's date is not used\./.test(pj9) && /board\(b\[0\], b\[1\], 'discovered link'\)/.test(bjr),
  'a discovered board role is read from its board (matched by job ID, then title); if the board no longer lists it, it is held and Google\'s copy is not used');

// score-v10: the contact's team and region (never someone from another team or region), the hold quote, discovery names
const tw = (h, t, tr) => H(`return contactTeamWhy(${JSON.stringify(h)}, ${JSON.stringify(t)}, ${JSON.stringify(tr)})`);
const rw = (h, m, l) => H(`return contactRegionWhy(${JSON.stringify(h)}, ${JSON.stringify(m)}, ${JSON.stringify(l || '')})`);
ok(/not the role's team/.test(tw('Head of Marketing Analytics', 'Account Executive', 'SALES')) || /not the role's team/.test(tw('Marketing Manager', 'Account Executive', 'SALES')), 'a marketing contact for an Account Executive role is refused (another team)');
ok(tw('Sales Manager, New Business', 'Account Executive', 'SALES') === '' && /names no function/.test(tw('Director', 'Account Executive', 'SALES')), 'a sales manager passes; a headline naming no team does not (C3: a bare "Director" needs a function)');
ok(rw('Sales Director, AMER', 'UK') !== '' && rw('Sales Director, EMEA', 'UK') === '' && rw('Sales Manager', 'UK') === '', 'an AMER contact for a UK role is refused; EMEA or no region passes');
ok(rw('Account Executive Manager, North America', 'Other', 'US') === '', 'a North America contact fits a US-only (Other) role');
const lq = H("return languageCheck('Who You Are: Fluent Polish & English, with 2 years in sales.').required[0]");
{ const nl = 'Medewerker rapportage & analyse. Als medewerker rapportage en analyse ben jij verantwoordelijk voor de rapportages van onze afdeling. Je werkt met Power BI en SQL en je bent een teamspeler. Wat vragen wij van jou? Een afgeronde hbo-opleiding, ervaring met data en een analytische blik. Wat bieden wij? Een goed salaris en een fijne werkplek bij een organisatie die er voor de zorg is.';
  const en = 'Revenue Operations Analyst. You will work with our sales team and the data team to build reports. Over ons: wij zijn een snelgroeiend bedrijf in de zorg met een team van 50 mensen. You have 2 years of experience with Salesforce and SQL, and you are a great communicator who loves to work with the team on what matters.';
  ok(lc7(nl).required.some(r => r.language === 'Dutch' && /written in Dutch/.test(r.quote)) && !lc7(en).required.length, 'score-v30: a posting written in Dutch is Dutch required (AZL); an English posting with a Dutch "about us" line is not'); }
ok(lq && lq.language === 'Polish' && /Fluent Polish/.test(lq.quote), `a language hold quotes the sentence that gives the reason ("${lq && lq.quote}")`);
ok(H("return prettySlug('harbourline')") === 'Harbourline' && H("return nameFitsSlug('Harlingen', 'harbourline')") === false && H("return nameFitsSlug('Harbour Line', 'harbourline')") === true,
  'discovery: a search-result name that does not fit the board slug is not used');
ok(/\(agent: check\)$/.test(H("return sectorOf('We build payments and banking software for SMEs.')")), 'discovery fills Sector, marked "(agent: check)"');
ok(C.exclude_title_keywords.includes('customer success') && !Object.values(C.tracks).some(t => (t.keywords || t.title_keywords || []).includes('customer success')), 'customer success roles are not targeted');

// score-v11: dates, markets, years and the US rule in the real Filter Postings node
const runOne = (p, extra) => new Function('$input', '$', filter)(one({ company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA', 'GTM'], holds: [],
  postings: [p], tracked_links: [], tracked_roles: [], held_links: [], ...(extra || {}) }), n => one(n === 'Config' ? C : {}))[0].json;
const P = (o) => ({ ...post('Business Analyst', 0), ...o });
const canonOf = u => H(`return canonUrl(${JSON.stringify(u)})`);
const jordan = runOne(P({ location: 'Amman, Amman Governorate, Jordan', pinned: true }));
ok(jordan.postings.length === 1 && jordan.postings[0].job_market === 'Other' && /Amman.*outside your markets/.test(jordan.postings[0].location_note),
  'your Job Link in Amman, Jordan: Market Other with a note, not the company\'s market (UAE)');
const yrs6 = runOne(P({ title: 'GTM Engineer', location: 'Remote', remote: true, description: 'Required Qualifications 6+ years in software engineering, growth engineering or marketing technology.' }));
ok(!yrs6.postings.length && yrs6.holds.some(h => /years_required: 6\+ \(max 3\)/.test(h.reason)), '"6+ years in software engineering" is held as 6+ years (max 3), however it is worded');
const pin = runOne(P({ date_trusted: false, date_source: 'first seen by the agent', first_seen: true }));
ok(!pin.postings.length && pin.holds.some(h => /^Date unknown: check yourself \(first seen by the agent\)/.test(h.reason)), 'a posting with no reliable date (Pinpoint "first seen") is held: "Date unknown: check yourself"');
const old8 = runOne(P({ posted_ms: Date.now() - 8 * 86400000, discovered: true }));
ok(!old8.postings.length && old8.holds.some(h => /^Too old \(posted \d{4}-\d{2}-\d{2}\)/.test(h.reason)) && runOne(P({ posted_ms: Date.now() - 6 * 86400000 })).postings.length === 1,
  'freshness is 7 days: 8 days old is held "Too old (posted <date>)", 6 days old is kept');
ok(runOne(P({ posted_ms: Date.now() - 30 * 86400000, pinned: true })).postings.length === 1, 'your own Job Link is the only exception to the 7 days');
// score-v17: a remote role limited to the US, a US state or US places is held "Needs US residence"; so is a Remote role whose text asks for it
const usLoc = runOne(P({ title: 'GTM Engineer', location: 'Remote-California; Seattle; Denver', remote: true, description: '2+ years in RevOps.' }));
const usUs = runOne(P({ title: 'GTM Engineer', location: 'United States (Remote)', remote: true, description: '2+ years in RevOps.' }));
const usTxt = runOne(P({ title: 'GTM Engineer', location: 'Remote', remote: true, description: 'You must be authorized to work in the United States. 2+ years in RevOps.' }));
const anyOk = runOne(P({ title: 'GTM Engineer', location: 'Remote', remote: true, description: 'We do not offer visa sponsorship. 2+ years in RevOps.' }));
const usPin = runOne(P({ title: 'GTM Engineer', location: 'Remote - Oregon', remote: true, pinned: true, description: '2+ years in RevOps.' }));
ok(!usLoc.postings.length && usLoc.holds.some(h => /^Needs US residence: limited to California, Seattle, Denver\./.test(h.reason))
  && !usUs.postings.length && usUs.holds.some(h => /^Needs US residence: /.test(h.reason))
  && !usTxt.postings.length && usTxt.holds.some(h => /^Needs US residence \(US work authorisation\): "/.test(h.reason))
  && anyOk.postings.length === 1 && anyOk.postings[0].job_market === 'Remote'
  && usPin.postings.length === 1 && /Needs US residence: .*Your own Job Link, kept\./.test(usPin.postings[0].location_note),
  'score-v17: a remote role limited to US states or places is held "Needs US residence", so is a remote role asking for US work authorisation; "no sponsorship" alone stays Remote; your Job Link is kept with a note');
const fresh1 = runOne(P({ posted_ms: Date.now() - 3600000 }));
ok(/^New \(24h\)\./.test(fresh1.postings[0].location_note), 'a posting from the last 24 hours gets "New (24h)" in Notes');
// score-v11: a role discovery finds again that is already your Job Link, or already in Pipeline, gets no "no longer lists it" hold
{
const pj11 = read('parse_jobs.js').replace('//@helpers', helpers).replace('//@careers', read('_careers.js'));
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;   // n8n runs a Code node as an async function
const gh = { jobs: [{ id: 555, title: 'Business Analyst', absolute_url: 'https://job-boards.greenhouse.io/acme/jobs/555', location: { name: 'Dubai' }, first_published: new Date().toISOString(), content: 'x'.repeat(300) }] };
const runPJ = async co => (await new AsyncFn('$input', '$', pj11)({ all: () => [{ json: { data: gh } }], first: () => ({ json: { data: gh } }) },
  n => n === 'Config' ? one(C) : n === 'Auto-fill Results' ? one(co) : n === 'Build Job Requests' ? { all: () => [{ json: { url: 'x', ats: 'greenhouse', slug: 'acme', how: 'careers page' } }] } : one({})))[0].json;
const link = 'https://job-boards.greenhouse.io/acme/jobs/555';
const base = { company: 'Acme', domain: 'acme.example', tracks: ['BA'], holds: [], tracked_links: [], job_links: [], discovered: [] };
const asJobLink = await runPJ({ ...base, job_links: [link], discovered: [{ link, title: 'Business Analyst - Acme', board: 'job-boards.greenhouse.io' }] });
const inPipe = await runPJ({ ...base, tracked_links: [canonOf(link)], discovered: [{ link: link + '/', title: 'Business Analyst', board: 'job-boards.greenhouse.io' }, { link: 'https://job-boards.greenhouse.io/acme/jobs/999', title: 'Gone Role', board: 'job-boards.greenhouse.io' }] });
ok(!asJobLink.holds.some(h => /no longer lists it/.test(h.reason)) && asJobLink.postings.find(p => p.pinned)
  && !inPipe.holds.some(h => h.role === 'Business Analyst' && /no longer lists it/.test(h.reason)) && inPipe.holds.some(h => h.role === 'Gone Role' && /no longer lists it/.test(h.reason)),
  'a role found again that is your Job Link or already in Pipeline is matched (no "no longer lists it" hold); a role the board does not list is still held');
}

// drafts: relocation only for UAE and Saudi roles
ok(!/relocat/i.test(H("return profileFor('Netherlands')")) && /relocat/i.test(H("return profileFor('UAE')")) && !/relocat/i.test(H("return profileFor('Remote')")),
  'a draft for a Netherlands or remote role gets a profile without relocation; a UAE role keeps it');


// Alumni schools (C3): a school searched only for some markets, and a similarly named university that never counts
{ const keep = C.alumni;
  C.alumni = { ...keep, schools: [
    { name: 'Northtown University', match: ['Northtown University', 'University of Northtown'], not: ['Northtown Metropolitan', 'Northtown University Hospital'], markets: [] },
    { name: 'Harbour Institute', match: ['Harbour Institute of Business', 'HIB'], not: [], markets: ['UAE', 'Pakistan'] }] };
  const r = H(`const s = m => alumniSchools(m).map(x => x.name).join();
    const hit = (t, m) => (schoolIn(t, alumniSchools(m)) || {}).name || '';
    return { uk: s('UK'), uae: s('UAE'), remote: s('Remote'),
      met: hit('Analyst at Acme. Education: Northtown Metropolitan University', 'UK'),
      hosp: hit('Nurse at Northtown University Hospital', 'UK'),
      both: hit('Northtown Metropolitan University; University of Northtown', 'UK'),
      hibUk: hit('Analyst. Education: HIB Karachi', 'UK'), hibUae: hit('Analyst. Education: HIB Karachi', 'UAE'),
      word: hit('Analyst at HIBERNIA Ltd', 'UAE') }`);
  C.alumni = keep;
  ok(r.uk === 'Northtown University' && r.uae === 'Northtown University,Harbour Institute' && r.remote === 'Northtown University',
    'alumni: the second school is searched only for its markets (UAE yes, UK and Remote no)');
  ok(!r.met && !r.hosp && r.both === 'Northtown University', 'alumni: a "not" university (Metropolitan, the hospital) never counts; a result that also names the real one does');
  ok(!r.hibUk && r.hibUae === 'Harbour Institute' && !r.word, 'alumni: the second school counts only in its markets, and a short name matches only as a whole word');
  const old = H(`CFG.alumni = { schools: ['Old Uni', 'Old University'], alumni_page: 'p' }; return alumniSchools('UK')`);
  C.alumni = keep;
  ok(old.length === 1 && old[0].name === 'Old Uni' && old[0].match.length === 2 && old[0].alumni_page === 'p', 'alumni: the older Config form (a list of names) is one school');
}


// score-v16: the employer a LinkedIn result shows as current (Hunter contacts and alumni), and the alumni role
{ const r = H(`const z = { title: 'Zoe Marsh - Chief People Officer', subtitle: 'London, England, United Kingdom · Chief People Officer · Autobay',
      snippet: 'Chief People Officer. Autobay. Feb 2024 - Present · Northmove.co.uk. 16 years 1 month. HR Manager.' };
    return { left: worksAtNow(z, 'Northmove'), now: worksAtNow(z, 'Autobay'),
      dash: worksAtNow({ title: 'Ann Lee - Sales Manager - Northmove | LinkedIn' }, 'Northmove'),
      at: worksAtNow({ title: 'Ann Lee - Sales Manager at Northmove' }, 'Northmove'),
      exp: worksAtNow({ title: 'Ann Lee - Northmove', snippet: 'London · Experience: Northmove · Education: Northtown University' }, 'Northmove'),
      past: worksAtNow({ title: 'Ann Lee - Analyst - Other Co | LinkedIn', snippet: 'Previously at Northmove for 3 years.' }, 'Northmove') }`);
  ok(!r.left && r.now && r.dash && r.at && r.exp && !r.past,
    'current employer: the subtitle, "at Company", the title\'s last part or "Experience:" decide; a past employer named on the page does not count');
  const keep = C.alumni;
  C.alumni = { ...keep, schools: [{ name: 'Northtown University', match: ['Northtown University'], not: [], markets: [] }], template: 'Hi [Name], fellow [School] graduate, [Role] at [Company].' };
  const code = read('alumni_rows.js').replace('//@helpers', helpers);
  const items = arr => ({ first: () => ({ json: arr[0] || {} }), all: () => arr.map(j => ({ json: j })) });
  const nodes = { Config: [C], 'Alumni Searches': [{ company: 'Northmove', market: 'UK', role: 'Business Analyst', track: 'BA', pipeline_id: 7 }],
    'Serper Alumni': [{ organic: [
      { title: 'Ben Ford - Northmove', subtitle: 'London · Analyst · Autobay', link: 'https://uk.linkedin.com/in/ben-ford', snippet: 'Northtown University. Northmove 2019-2022.' },
      { title: 'Cara Diaz - Northmove', subtitle: 'London, England, United Kingdom · Northmove', link: 'https://uk.linkedin.com/in/cara-diaz', snippet: 'Experience: Northmove · Education: Northtown University' } ] }],
    'Read Outreach': [], 'Build Run Output': [{ out_follow: '' }] };
  const out = new Function('$', code)(n => items(nodes[n] || []))[0].json;
  C.alumni = keep;
  ok(out.outreach.length === 1 && out.outreach[0].Name === 'Cara Diaz' && out.outreach[0]['Their Role'] === '',
    'alumni: a past employee is skipped; a result titled "Name - Company" leaves Their Role blank');
}


// ---------- score-v16: track priority, SDR/BDR, SALES cap, GTM titles, discovery ----------
{ const sdr = ['SDR', 'BDR - EMEA', 'Sales Development Representative', 'Sales Development Associate', 'Business Development Representative', 'Enterprise Sales Development Rep', 'Business Development Associate'];
  const notSdr = ['Business Development Manager', 'Account Executive', 'Account Manager', 'Sales Operations Analyst'];
  ok(H(`return ${JSON.stringify(sdr)}.every(t => sdrTitle(t)) && !${JSON.stringify(notSdr)}.some(t => sdrTitle(t))`),
    'SDR/BDR titles and close variants are caught; Business Development Manager, Account Executive and Account Manager are not');
  const f = runFilter(['GTM', 'SALES'], ['Sales Development Representative', 'Account Executive', 'BDR (UK&I)', 'Account Manager']);
  ok(f.postings.map(p => p.title).join() === 'Account Executive,Account Manager' && f.holds.filter(h => /^SDR\/BDR excluded\. /.test(h.reason)).length === 2,
    'Filter Postings: SDR and BDR roles go to Holds ("SDR/BDR excluded"); Account Executive and Account Manager stay under SALES');
  const gtm = ['GTM Engineer', 'Go-to-Market Engineer', 'Revenue Operations Analyst', 'Revenue Operations Associate', 'Revenue Operations Specialist', 'Sales Operations Analyst',
    'RevOps Analyst', 'CRM Operations Analyst', 'HubSpot Operations Analyst', 'Salesforce Operations Analyst'];
  const got = gtm.map(t => track(t));
  ok(got.every(x => x === 'GTM'), `GTM titles are read as GTM (${gtm.filter((t, i) => got[i] !== 'GTM').join(', ') || 'all ' + gtm.length})`);
  ok(H(`return ${JSON.stringify(gtm)}.every(t => titleTrack(t, Object.keys(CFG.tracks)) === 'GTM')`), 'the daily board check reads the same GTM titles as GTM');
  ok(H("return ['SALES', 'PRODUCT', 'GTM', 'STRAT', 'BA'].sort((a, b) => trackRank(a) - trackRank(b)).join()") === 'GTM,BA,STRAT,PRODUCT,SALES', 'track priority: GTM, BA, STRAT, PRODUCT, SALES');
  const role = (job_link, track, tier, extra = {}) => ({ job_link, track, tier, posted_date: C.today, age_days: 1, market_rank: 1, fit_score: 80, ...extra });
  const order = H(`return [${JSON.stringify(role('s', 'SALES', 'A'))}, ${JSON.stringify(role('g', 'GTM', 'B'))}, ${JSON.stringify(role('b', 'BA', 'A'))}, ${JSON.stringify(role('gA', 'GTM', 'A'))}].sort(byRolePriority).map(r => r.job_link).join()`);
  ok(order === 'gA,b,g,s', `Pipeline order (score-v17): SALES after every other track whatever the tier; then tier, then track priority (${order})`);
  const o2 = H(`return [${JSON.stringify(role('b70', 'BA', 'A', { fit_score: 70 }))}, ${JSON.stringify(role('g60', 'GTM', 'A', { fit_score: 60 }))}, ${JSON.stringify(role('b90', 'BA', 'A', { fit_score: 90 }))}, ${JSON.stringify(role('pB', 'PRODUCT', 'B', { fit_score: 99 }))}, ${JSON.stringify(role('sA', 'SALES', 'A', { fit_score: 99 }))}].sort(byRolePriority).map(r => r.job_link).join()`);
  ok(o2 === 'g60,b90,b70,pB,sA', `within the other tracks: tier, track priority, then fit; a Tier A SALES role after a Tier B PRODUCT role (${o2})`);
  ok(H(`return [${JSON.stringify({ ...role('s', 'SALES', 'A'), market_rank: 0, job_id: 's' })}, ${JSON.stringify({ ...role('p', 'PRODUCT', 'B'), market_rank: 0, job_id: 'p' })}].sort(byContactPriority).map(r => r.job_id).join()`) === 'p,s',
    'drafts and Hunter lookups use the same rule: SALES last');
  const nt = { 'Revenue Analyst': 'GTM', 'Sales Strategy Analyst': 'GTM', 'Commercial Operations Analyst': 'GTM', 'Business Systems Analyst': 'BA', 'Deal Desk Analyst': 'GTM',
    'Marketing Operations Analyst': 'GTM', 'CRM Analyst': 'GTM', 'Financial Analyst': 'BA' };
  const ntBad = Object.entries(nt).filter(([t, k]) => track(t) !== k || H(`return titleTrack(${JSON.stringify(t)}, ['STRAT', 'BA', 'GTM', 'PRODUCT', 'SALES'])`) !== k
    || H(`return trackFromText(${JSON.stringify(t)}, '', ['STRAT', 'BA', 'GTM'])`).track !== k);
  ok(!ntBad.length, `score-v17 titles: ${Object.entries(nt).map(([t, k]) => t + ' ' + k).join(', ')}, in research and the board check, whatever the company's track order` + (ntBad.length ? ` (wrong: ${ntBad.map(x => x[0]).join(', ')})` : ''));
  ok(!track('Salesforce Administrator') && !track('Sales Enablement Associate') && !track('HubSpot Administrator'), 'Salesforce/HubSpot Administrator and Sales Enablement are not added');
  ok(!['GTM', 'BA'].includes(track('Partner Operations Associate')) && !['GTM', 'BA'].includes(H("return titleTrack('Partner Operations Associate', ['GTM', 'BA', 'STRAT'])")), `Partner Operations Associate is not a GTM or BA title (${track('Partner Operations Associate') || 'no track'})`);
  const cap = rs => H(`return [...salesCapHeld([{ roles: ${JSON.stringify(rs)} }])].sort().join()`);
  const S = (n, x) => role('s' + n, 'SALES', 'A', { fit_score: 90 - n, ...x }), O = n => role('o' + n, 'BA', 'A');
  ok(cap([S(1), S(2), S(3), O(1), O(2), O(3), O(4)]) === 's3', 'SALES cap: 4 other rows and 3 SALES = 2 SALES kept (one in three of 6), the weakest held');
  ok(cap([S(1), S(2)]) === 's2' && cap([S(1)]) === '' && cap([S(1), S(2), O(1)]) === 's2', 'SALES cap: at least one SALES row; one in three rounds down');
  ok(cap([S(1, { pinned: true }), S(2), O(1), O(2)]) === 's2', 'SALES cap: your own Job Link is always kept and counts towards the SALES rows');
  ok(cap([S(1, { posted_date: '2026-01-01' }), S(2), O(1), O(2)]) === '', 'SALES cap: a role that fails the final date check does not count');
  const qs = disc(C), wcq = q => q.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean).length, nonProd = qs.filter(x => !x.keywords.includes('APM'));
  ok(qs.length === 12 && qs.every(x => wcq(x.q) <= 32) && nonProd.every(x => x.keywords.includes('GTM Engineer') && x.keywords.includes('Revenue Operations'))
    && qs.filter(x => x.market !== 'Oman').length === 11 && qs.some(x => /\(Ireland OR Dublin OR Netherlands OR Amsterdam\)/.test(x.q)) && qs.some(x => /\(Doha OR Qatar\)/.test(x.q)) && qs.filter(x => x.market === 'UK').length >= 2
    && qs.some(x => x.keywords.join() === 'Associate Product Manager,Product Analyst,APM' && /London OR UK OR Dubai OR UAE OR remote/.test(x.q) && C.discovery.ats_sites.every(st => x.q.includes('site:' + st))),
    `discovery: 12 searches within 32 words (${qs.map(x => wcq(x.q)).join(', ')}); GTM Engineer and Revenue Operations in every non-product search; Ireland + Netherlands and Qatar apart; one Product search; one Oman search (job boards, Bayt, GulfTalent)`);
  const om = qs.filter(x => x.market === 'Oman');
  ok(om.length === 1 && /site:bayt\.com/.test(om[0].q) && /site:gulftalent\.com/.test(om[0].q) && /site:jobs\.ashbyhq\.com/.test(om[0].q) && /\(Muscat OR Oman\)/.test(om[0].q) && qs.every(x => !/AI-native/.test(x.q) || wcq(x.q) <= 32)
    && C.discovery.tech_tilt_words[0] === 'AI-native', `Oman: one search within 32 words (${wcq(om[0].q)}: ${om[0].keywords.join(', ')}); AI-native is the first tech word, added where it fits`);
  const dc = new Function('$input', '$', read('discovery_build.js').replace('//@helpers', helpers))(one({}), n => one(n === 'Config' ? { ...C, discovery: { ...C.discovery, tech_tilt_words: [], max_query_words: 20,
    searches: [{ market: 'UK', location: 'London', keywords: ['GTM Engineer', 'Revenue Operations', 'Business Analyst', 'Data Analyst', 'Strategy Associate', 'Strategy & Operations'], boards: ['ATS'] }] } } : {})).map(i => i.json);
  ok(dc[0].keywords.join() === 'GTM Engineer,Revenue Operations,Business Analyst' && wcq(dc[0].q) <= 20, `cut order: Data Analyst first, then Strategy, then Business Analyst; GTM Engineer and Revenue Operations stay (${dc[0].keywords.join(', ')})`);
  const dc2 = new Function('$input', '$', read('discovery_build.js').replace('//@helpers', helpers))(one({}), n => one(n === 'Config' ? { ...C, discovery: { ...C.discovery, tech_tilt_words: [], max_query_words: 12,
    searches: [{ market: 'UK', location: 'London', keywords: ['GTM Engineer', 'Revenue Operations', 'Business Analyst', 'Data Analyst', 'Strategy Associate'], boards: ['ATS'] }] } } : {})).map(i => i.json);
  ok(dc2[0].keywords.join() === 'GTM Engineer,Revenue Operations', `never cut GTM Engineer or Revenue Operations (${dc2[0].keywords.join(', ')})`);
}


// score-v16: canonUrl keeps job-ID parameters, so postings on one careers page stay apart
{ const a = canonOf('https://miragepay.example/jobs/search?gh_jid=111&utm_source=x'), b = canonOf('https://www.miragepay.example/jobs/search/?gh_jid=222');
  ok(a === 'https://miragepay.example/jobs/search?gh_jid=111' && a !== b && canonOf('https://harbour.example/job?jobId=9&jobId=9&ref=li') === 'https://harbour.example/job?jobid=9'
    && canonOf('https://x.example/careers/role?utm_campaign=a') === 'https://x.example/careers/role',
    'canonUrl keeps job-ID parameters (gh_jid, jobId; repeated ones once) and drops tracking ones');
  const tracked = [canonOf('https://miragepay.example/jobs/search?gh_jid=111')];
  const r1 = runOne(P({ url: 'https://miragepay.example/jobs/search?gh_jid=222' }), { tracked_links: tracked });
  const r2 = runOne(P({ url: 'https://miragepay.example/jobs/search?gh_jid=111&utm_source=li' }), { tracked_links: tracked });
  ok(r1.postings.length === 1 && !r2.postings.length, '"already in Pipeline" uses the fixed links: another gh_jid on the same page is a new role, the same one is not');
  const h1 = runOne(P({ url: 'https://miragepay.example/jobs/search?gh_jid=222', first_seen: true, date_trusted: true }), { held_links: tracked });
  ok(h1.postings.length === 1, '"already held" uses the fixed links too');
}

// 18 Nov 2026: an Account Executive title is SALES even with STRAT or GTM words (KinFitz, ID 71); a V.I.E. posting is held;
// three more recruitment agencies
{
  const kf = 'Founding Account Executive (AI Transformation)';
  ok(track(kf) === 'SALES' && H(`return titleTrack(${JSON.stringify(kf)}, ['STRAT', 'SALES'])`) === 'SALES' && H(`return titleTrack(${JSON.stringify(kf)}, ['STRAT'])`) === '',
    'Account Executive with STRAT words: SALES with every track; at a STRAT-only company it is off-track, never STRAT');
  ok(track('AI Transformation Analyst') === 'STRAT' && track('Sales Strategy Analyst') === 'GTM', 'other titles unchanged (AI Transformation Analyst STRAT, Sales Strategy Analyst GTM)');
  const vf = runFilterD([['Business Analyst - V.I.E.', 'SQL and Excel.'], ['Data Analyst', 'This is a VIE contract (Volontariat International en Entreprise) for 12 months.'],
    ['Risk Analyst', 'Qualité de vie au travail. SQL and Excel.']]);
  const vh = vf.holds.filter(h => /^V\.I\.E\.: usually EU citizens only/.test(h.reason));
  ok(vh.length === 2 && vh.every(h => h.stage === 'eligibility') && vf.postings.map(p => p.title).join() === 'Risk Analyst',
    'V.I.E. in the title or text is held "V.I.E.: usually EU citizens only"; the French word "vie" is not');
  ok(new Function('$', helpers + '\n' + read('_sources.js') + '\nreturn ' + `[srcTextCheck({ title: 'Commercial Analyst (VIE)', description: '' }, 'UAE'), srcTextCheck({ title: 'Commercial Analyst', description: 'Volontariat International en Entreprise. ' + 'x'.repeat(400) }, 'UAE')].map(r => r && r.key).join()`)(n => one(n === 'Config' ? C : {})) === 'vie,vie',
    'role-first: V.I.E. in the title (no text yet) or the text is held before choosing');
  ok(['Akkodis', 'Advanced Resource Managers', 'DSJ Global'].every(n => /recruitment agency/.test(H(`return agencyWhy(${JSON.stringify(n)}, 'Business Analyst', '')`))),
    'Akkodis, Advanced Resource Managers and DSJ Global are recruitment agencies');
}

// score-v28 (18 Nov pm): consulting skip words: SAP, SOC, cyber/security, compliance/AML/KYC/regulatory titles get no track at a consulting target
{
  const T = (t, sec) => H(`return titleTrack(${JSON.stringify(t)}, ${JSON.stringify(Object.keys(C.tracks))}, ${JSON.stringify(sec)})`);
  const skip = ['SAP Analytics Cloud Planning Manager', 'MTO SAP Analytics', 'SOC Analyst', 'Cyber Security Consultant', 'Cybersecurity Analyst', 'Security Risk Consultant',
    'Compliance Consultant', 'AML Analyst', 'KYC Analyst', 'Regulatory Consultant'];
  const bad = skip.filter(t => T(t, 'Consulting') !== '');
  ok(!bad.length, `consulting target: SAP, SOC, cyber, security, compliance, AML, KYC, regulatory titles get no track${bad.length ? ' (not: ' + bad.join(', ') + ')' : ''}`);
  const keep = ['Data Consultant', 'Analytics Consultant', 'Strategy Consultant', 'Business Analyst', 'RevOps Consultant', 'CRM Consultant', 'Salesforce Consultant', 'HubSpot Consultant'];
  const lost = keep.filter(t => T(t, 'Consulting') === '');
  ok(!lost.length, `consulting target: data, analytics, strategy, BA, RevOps, CRM, Salesforce and HubSpot consultant titles keep a track${lost.length ? ' (lost: ' + lost.join(', ') + ')' : ''}`);
  ok(T('SAP Business Analyst', 'Software') === 'BA', 'outside consulting an SAP Business Analyst title is still BA');
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
