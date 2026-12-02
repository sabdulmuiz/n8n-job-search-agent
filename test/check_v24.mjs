// Checks score-v24, outside n8n, on made-up postings: misplaced fields in the model's reply (eligibility flags inside
// "criteria") are moved back out, and security clearance is decided in code before scoring (UK held, elsewhere a note).
// Usage: node test/check_v24.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-17', toMillis: () => Date.parse('2026-11-17T07:45:00Z') };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const FixedDate = class extends Date { static now() { return Date.parse('2026-11-17T07:45:00Z'); } };   // 27 Nov 2026: the run's start is the test's own day, not today
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), FixedDate)[0].json;
const helpers = read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js');
const H = new Function('$', helpers + '\nreturn { clearanceNeeded, srcTextCheck };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// ---- 1. security clearance wording ----
const yes = ['You must hold active SC clearance.', 'DV cleared candidates only.', 'BPSS + SC required before start.', 'Successful candidates will need security clearance.',
  'You must be eligible for SC clearance.', 'Must be able to obtain and maintain UK security clearance.', 'Developed Vetting (DV) is required.', 'Candidates must be eligible for national security vetting.',
  'Active TS/SCI clearance.', 'SC/DV clearance.', 'Clearance is required for this role.', 'You will be willing to undergo security vetting.'];
const no = ['No security clearance is needed for this role.', 'We work with SC Johnson and DV Capital as clients.', 'The role does not require security clearance.',
  'A basic BPSS check is part of onboarding.', 'Strong SQL and Excel; scorecards and dashboards.'];
ok(yes.every(t => H.clearanceNeeded(t)), 'clearance wording found: SC, DV, BPSS + SC, "security clearance", "eligible for SC clearance", vetting, TS/SCI, "clearance is required"');
ok(no.every(t => !H.clearanceNeeded(t)), 'not clearance: "no security clearance is needed", client names, "does not require", BPSS alone, ordinary text');
ok(/hold active SC clearance/.test(H.clearanceNeeded('About us. You must hold active SC clearance. Apply now.')), 'the hold quotes the posting');
const desc = 'Analyst role in our public sector practice. '.repeat(10) + 'You must be eligible for SC clearance.';
const uk = H.srcTextCheck({ title: 'Business Analyst', description: desc }, 'UK');
const uae = H.srcTextCheck({ title: 'Business Analyst', description: desc }, 'UAE');
ok(uk && uk.key === 'security clearance' && /^Needs UK security clearance: ".*eligible for SC clearance/.test(uk.reason) && !uae,
  'role-first: a UK role asking for clearance is held before it is chosen ("Needs UK security clearance"); a UAE one is not held');

// ---- 2. Filter Postings: UK held, other markets a note, your own Job Link kept ----
const filt = read('filter_postings.js').replace('//@helpers', () => read('_helpers.js'));
const post = (id, market, extra = {}) => ({ job_id: id, title: 'Business Analyst', description: desc, url: 'https://jobs.example/' + id, location: market === 'UK' ? 'London, United Kingdom' : 'Dubai, United Arab Emirates',
  posted_date: '2026-11-16', posted_ms: Date.parse('2026-11-16T09:00:00Z'), date_trusted: true, date_source: 'greenhouse.first_published', age_days: 1, ...extra });
const state = { company: 'Northwind Advisory', domain: 'northwind.example', market: 'UK', tracks: ['BA'], linkedin_name: 'Northwind Advisory', startup: false, sector: 'Consulting',
  holds: [], stats: {}, postings: [post('1', 'UK'), post('2', 'UAE'), post('3', 'UK', { pinned: true })], sponsor: { status: 'Yes', why: 'test' } };
let F = null;
try { F = new Function('$input', '$', filt)(one(state), n => n === 'Config' ? one(C) : one({}))[0].json; } catch (e) { console.log('filter error: ' + e.message); }
if (F) { if (process.env.DEBUG) console.log(JSON.stringify(F.holds.map(h => h.reason)), JSON.stringify((F.postings || []).map(p => [p.job_id, p.location_note])));
  const kept = id => (F.postings || []).find(p => p.job_id === id);
  ok(F.holds.some(h => h.role === 'Business Analyst' && /Needs UK security clearance: ".*SC clearance/.test(h.reason) && /jobs\.example\/1/.test(h.reason)) && !kept('1'),
    'Filter Postings: the UK role asking for clearance is held "Needs UK security clearance"');
  ok(kept('2') && /Mentions security clearance/.test(kept('2').location_note), 'Filter Postings: a role in another market is kept, with a "Mentions security clearance" note');
  ok(kept('3') && /Needs UK security clearance.*Your own Job Link, kept/.test(kept('3').location_note), 'Filter Postings: your own Job Link is kept, with the note');
} else ok(false, 'Filter Postings ran');

// ---- 3. Score & Gates: fields the model put inside "criteria" are moved back out ----
const gates = read('score_gates.js').replace('//@helpers', () => read('_helpers.js'));
const runGates = (postings, replies) => new Function('$input', '$', gates)(one({ company: 'Harbour Example', domain: 'harbour.example', market: 'Ireland', tracks: ['STRAT'], linkedin_name: 'Harbour Example',
  startup: false, holds: [], stats: { llm_calls: 0 }, postings, candidates: [], links: {}, searches_run: [], llm_ok: true, llm_attempts: 1, llm_started_ms: Date.now(), llm_model_used: 'test',
  llm_response: { choices: [{ message: { content: JSON.stringify({ postings: replies }) } }] } }), n => one(n === 'Config' ? C : {}))[0].json;
const P = (id, title) => ({ job_id: id, title, description: 'Build Excel and SQL models for planning and run the weekly business review. 1-3 years of experience.', url: 'https://jobs.example/h' + id,
  job_market: 'Ireland', market_rank: 1, track: 'STRAT', posted_date: '2026-11-16', age_days: 1, date_source: 'lever.createdAt' });
const crit = { track_match: { points: 30, evidence: 'e' }, seniority_fit: { points: 25, evidence: 'e' }, skills_overlap: { points: 25, evidence: 'e' }, domain_relevance: { points: 20, evidence: 'e' } };
const nested = { job_id: 'r2', criteria: { ...crit, fit_score: 100, fit_reason: 'clearance needed', eligibility_flags: [{ type: 'clearance', quote: 'An active national security clearance is required to start.', years: 0 }], missing_info: [], contacts: [] } };
const G = runGates([P('r2', 'Business Operations Associate, Public Sector')], [nested]);
ok(!G.roles_out.some(r => r.job_id === 'r2') && G.holds.some(h => /clearance/i.test(h.reason)),
  'Score & Gates: a clearance flag the model put inside "criteria" still holds the role (16 Nov replay: it was Tier A, fit 100)');
const G2 = runGates([P('r3', 'Business Operations Associate')], [{ job_id: 'r3', criteria: { ...crit, fit_score: 100, eligibility_flags: [], contacts: [] } }]);
ok(G2.roles_out.some(r => r.job_id === 'r3' && r.tier === 'A') && !G2.holds.some(h => /parse failed/.test(h.reason)), 'Score & Gates: a misplaced fit_score alone still scores normally (no parse failure)');

// score-v30: the IG Group reply (19 Nov 2026): one posting split into pieces is folded back and scored
{ const { domain_relevance, ...three } = crit;
  const split = [{ job_id: 'r4', criteria: three }, { domain_relevance }, 'fit_score', ':95', 'fit_reason', ':', 'Strong alignment across track', 'seniority', 'skills and domain.', 'eligibility_flags', ':', [], 'missing_info', ':', [], 'contacts', ':', []];
  const G3 = runGates([P('r4', 'Commercial Strategy Associate')], split);
  ok(G3.roles_out.some(r => r.job_id === 'r4') && !G3.holds.some(h => /parse failed/.test(h.reason)), 'Score & Gates: a postings array split into pieces (IG Group) is folded back and scored'); }
console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
