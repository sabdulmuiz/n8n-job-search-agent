// Checks the scoring rules decided in code (score-v4, score-v6, score-v7): track and seniority points, and no Tier A without a
// track match. Runs the real Score & Gates node on fictional postings with two different model replies.
// The Risk Data Analyst case mirrors a real swing (6 Nov 2026): same model, same posting, 70 one day and 45 the next.
// Usage: node test/check_scoring.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-06', toMillis: () => Date.now() };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const helpers = read('_helpers.js');
const gates = read('score_gates.js').replace('//@helpers', helpers);
const H = body => new Function('$', helpers + '\n' + body)(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

const posting = (job_id, title, description, extra = {}) => ({ job_id, title, description, url: 'https://jobs.example/' + job_id, job_market: 'Remote', market_rank: 2,
  track: 'BA', posted_date: '2026-11-06', age_days: 0, date_source: 'first seen by the agent', ...extra });
const reply = (job_id, pts, extra = {}) => ({ job_id, fit_score: Object.values(pts).reduce((a, b) => a + b, 0), fit_reason: 'model line',
  criteria: Object.fromEntries(Object.entries(pts).map(([k, v]) => [k, { points: v, evidence: k === 'track_match' && !v ? 'Role is not one of the target tracks' : 'evidence' }])),
  eligibility_flags: [], missing_info: [], contacts: [], ...extra });
const run = (postings, replies) => {
  const state = { company: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', tracks: ['BA', 'GTM', 'STRAT'], linkedin_name: 'Mirage Pay', startup: false,
    holds: [], stats: { llm_calls: 0 }, postings, candidates: [], links: {}, searches_run: [], llm_ok: true, llm_attempts: 1, llm_started_ms: Date.now(), llm_model_used: 'test',
    llm_response: { choices: [{ message: { content: JSON.stringify({ postings: replies }) } }] } };
  return new Function('$input', '$', gates)(one(state), n => one(n === 'Config' ? C : {}))[0].json;
};
const roleOf = (out, id) => out.roles_out.find(r => r.job_id === id);
const holdOf = (out, title) => out.holds.find(h => h.role === title);

// 1. The helpers
ok(H("return JSON.stringify(trackFromText('Risk Data Analyst', '', ['BA','GTM','STRAT']))") === JSON.stringify({ track: 'BA', keyword: 'data analyst', from: 'title' }),
  'track: "Risk Data Analyst" matches BA ("data analyst" in the title)');
ok(H("return trackFromText('Software Engineer', 'We build payment rails in Go and Rust.', ['BA'])") === null, 'track: "Software Engineer" matches none of your tracks');
ok(H("return trackFromText('Team Member (Riyadh)', 'Revenue Operations team: own the CRM and the forecast.', ['BA']).track") === 'GTM',
  'track: a title with no keyword falls back to the opening of the description (Revenue Operations = GTM)');
ok(H("return [seniorityPoints('Risk Data Analyst', NaN, 25).points, seniorityPoints('Senior Business Analyst', NaN, 25).points, seniorityPoints('Senior Business Analyst', 2, 25).points, seniorityPoints('Strategy Manager', 6, 25).points, seniorityPoints(\"Founder's Office\", NaN, 25).points].join()") === '25,10,25,0,0',
  'seniority: analyst title 25; senior title with no years 10; senior with 2 years 25; 6 years 0; nothing stated 0');
// score-v6: no years stated
const sp = (t, y) => H(`return JSON.stringify(seniorityPoints(${JSON.stringify(t)}, ${y}, 25))`);
const nonSenior = ['Business Analyst', 'Strategy Associate', 'Sales Executive', 'Implementation Specialist', 'Business Development Representative', 'Account Manager I', 'Key Account Manager', 'Partnerships Executive'];
ok(nonSenior.every(t => { const r = JSON.parse(sp(t, 'NaN')); return r.points === 25 && r.note === 'Years not stated.'; }),
  'no years stated, non-senior title (analyst, associate, executive, specialist, representative, any SALES title incl. "manager"): 25, Notes "Years not stated"');
const senior = ['Senior Business Analyst', 'Lead Data Analyst', 'Head of Revenue Operations', 'Principal Strategy Associate', 'Strategy Manager', 'Senior Account Manager', 'Revenue Operations Manager'];
ok(senior.every(t => { const r = JSON.parse(sp(t, 'NaN')); return r.points === 10 && r.cap_b === true && /^(Senior|Manager) title, years not stated: check the level\.$/.test(r.note); }),
  'no years stated, senior title (senior, lead, head, principal, or manager outside SALES): 10 and Tier B at most (C3: managers too), Notes "... title, years not stated: check the level"');
ok(JSON.parse(sp('Senior Account Manager', 3)).points === 25 && JSON.parse(sp('Account Executive', 4)).points === 0 && !JSON.parse(sp('Account Executive', 2)).note,
  'years stated: 3 or less = 25 (any title, no note); more than 3 = 0 (and held)');
ok(H("return [yearsAsked([{type:'years',quote:'2-4 years',years:2}], ''), yearsAsked([], 'You have 2–4 years of experience in risk management.'), yearsAsked([], 'Founded 10 years ago in Dubai.'), yearsAsked([], 'You bring 2+ years in a GTM, RevOps or sales role.'), yearsAsked([], 'Minimum eight years of leadership experience.')].map(String).join()") === '2,2,NaN,2,8',
  'years: from the model\'s years flag, else "N years ... experience" in the description (not "founded 10 years ago")');

// 2. The Risk Data Analyst swing: the two model replies from 5 and 6 Nov now give the same score and tier
const desc = 'About Mirage Pay: a payments company in Dubai. What you will do: build risk models and fraud dashboards. What we are looking for: 2–4 years of experience in risk management, fraud analytics, or a related data-driven role. SQL and Python.';
const p = posting('mp:1', 'Risk Data Analyst', desc);
const day1 = run([p], [reply('mp:1', { track_match: 0, seniority_fit: 25, skills_overlap: 25, domain_relevance: 20 })]);
const day2 = run([posting('mp:1', 'Risk Data Analyst', desc)], [reply('mp:1', { track_match: 0, seniority_fit: 0, skills_overlap: 25, domain_relevance: 20 }, { missing_info: ['risk management experience'] })]);
const r1 = roleOf(day1, 'mp:1'), r2 = roleOf(day2, 'mp:1');
ok(r1 && r2 && r1.fit_score === r2.fit_score && r1.tier === r2.tier, `Risk Data Analyst: both model replies give the same result (${r1 && r1.fit_score}/${r1 && r1.tier} and ${r2 && r2.fit_score}/${r2 && r2.tier})`);
ok(r1 && r1.fit_score === 100 && r1.tier === 'A' && r1.track === 'BA' && /track BA \("data analyst" in the title\), seniority 25: asks 2\+ years/.test(r1.fit_reason),
  'Risk Data Analyst: track BA and seniority 25 decided in code, recorded in Fit Reason (fit 100, Tier A)');

// 3. A title outside your tracks never reaches Tier A, however high the model's other points
const se = posting('mp:2', 'Software Engineer', 'Mirage Pay engineering. You have 2 years of experience with Go. SQL and Python.', { pinned: true });
const out3 = run([se], [reply('mp:2', { track_match: 30, seniority_fit: 25, skills_overlap: 25, domain_relevance: 20 })]);
const r3 = roleOf(out3, 'mp:2');
// score-v42: Go is not a stack the -20 rule names (eng_stack), so the fit stays 70
ok(r3 && r3.tier === 'B' && r3.fit_score === 70 && /Tier B at most: the title matches none of your tracks/.test(r3.track_note),
  `Software Engineer (your Job Link): track points 0 in code, fit ${r3 && r3.fit_score}, capped at Tier B with a note`);
const out4 = run([posting('mp:3', 'Software Engineer', 'Go and Rust. No years stated.', { pinned: true })], [reply('mp:3', { track_match: 30, seniority_fit: 25, skills_overlap: 25, domain_relevance: 20 })]);
ok(!roleOf(out4, 'mp:3') && /fit gate/.test((holdOf(out4, 'Software Engineer') || {}).stage), 'Software Engineer with no years stated: fit 45, held at the fit gate');

// 4. Skills + domain (the model's 45 points) must reach 20 for Tier B and 30 for Tier A (score-v5)
const ba = (id, sk, dm) => run([posting(id, 'Business Analyst', 'Mirage Pay. 2 years of experience. SQL.')], [reply(id, { track_match: 30, seniority_fit: 25, skills_overlap: sk, domain_relevance: dm })]);
const lo = ba('mp:4', 5, 5), mid = ba('mp:5', 15, 10), hi = ba('mp:6', 20, 10);
ok(!roleOf(lo, 'mp:4') && (holdOf(lo, 'Business Analyst') || {}).stage === 'fit gate' && /Skip: fit 65, but skills\/domain too low \(10\/45\)/.test(holdOf(lo, 'Business Analyst').reason),
  'analyst title in your track, skills + domain 10: held at the fit gate ("skills/domain too low (10/45)") although track and seniority are full');
ok(roleOf(mid, 'mp:5') && roleOf(mid, 'mp:5').tier === 'B' && roleOf(mid, 'mp:5').fit_score === 80 && /Tier B at most: skills\/domain 25\/45/.test(roleOf(mid, 'mp:5').track_note),
  'same role with skills + domain 25: Tier B (fit 80, but under 30 for Tier A), with a note');
ok(roleOf(hi, 'mp:6') && roleOf(hi, 'mp:6').tier === 'A', 'same role with skills + domain 30: Tier A');
ok(r1.tier === 'A' && r2.tier === 'A', 'Risk Data Analyst (skills 25 + domain 20 = 45) stays Tier A');
const snip = run([posting('mp:7', 'Business Analyst', 'snippet', { pinned: true, snippet_only: true })], [reply('mp:7', { track_match: 30, seniority_fit: 25, skills_overlap: 5, domain_relevance: 5 })]);
ok(/^Scored from Google's snippet only \(fit 65, but skills\/domain too low \(10\/45\)\): the score may be low, check the posting$/.test((holdOf(snip, 'Business Analyst') || {}).reason || ''),
  'your Job Link scored from a snippet with low skills/domain: "check yourself", not a fit-gate Skip');

// 4b. score-v7: a senior title with no years stated reaches Tier B at most; the fit-gate reason never says "model said undefined"
const full = { track_match: 30, seniority_fit: 25, skills_overlap: 25, domain_relevance: 20 };
const sNo = run([posting('mp:20', 'Senior Business Analyst', 'Mirage Pay. SQL and Python.')], [reply('mp:20', full)]);
const rNo = roleOf(sNo, 'mp:20');
// score-v42: the Senior title loses 15 in code (fitAdjust): 85 -> 70
ok(rNo && rNo.fit_score === 70 && rNo.tier === 'B' && /Tier B at most: senior title with no years stated/.test(rNo.track_note) && rNo.seniority_note === 'Senior title, years not stated: check the level.',
  `Senior Business Analyst, no years stated: fit ${rNo && rNo.fit_score}, Tier B at most, the "check the level" note kept`);
const sYrs = roleOf(run([posting('mp:21', 'Senior Business Analyst', 'Mirage Pay. 2 years of experience. SQL.')], [reply('mp:21', full)]), 'mp:21');
const lNo = roleOf(run([posting('mp:22', 'Lead Data Analyst', 'Mirage Pay. SQL.')], [reply('mp:22', full)]), 'mp:22');
const pmNo = roleOf(run([posting('mp:23', 'Product Manager', 'Mirage Pay. SQL.')], [reply('mp:23', full)]), 'mp:23');
// score-v42: Senior with 2 years 100 - 15 = 85 (still Tier A at the 85 line); a plain Product Manager now loses 15 (Manager title): Tier B
ok(sYrs && sYrs.tier === 'A' && sYrs.fit_score === 85 && lNo && lNo.tier === 'B' && pmNo && pmNo.tier === 'B' && pmNo.track === 'PRODUCT' && pmNo.seniority_note === 'Product title, years not stated: check the level.',
  'Senior with 2 years stated: Tier A at 85; Lead, no years: Tier B; plain Product Manager, no years: Tier B (Manager title, score-v42)');
const noTotal = run([posting('mp:24', 'Business Analyst', 'Mirage Pay. 2 years of experience.')], [reply('mp:24', { track_match: 30, seniority_fit: 25, skills_overlap: 5, domain_relevance: 5 }, { fit_score: undefined })]);
const otherTotal = run([posting('mp:25', 'Business Analyst', 'Mirage Pay. 2 years of experience.')], [reply('mp:25', { track_match: 0, seniority_fit: 25, skills_overlap: 5, domain_relevance: 5 })]);
ok(/^Skip: fit 65, but skills\/domain too low \(10\/45\)\. model line \[code: [^\]]*\]$/.test((holdOf(noTotal, 'Business Analyst') || {}).reason || '') && !/undefined/.test(holdOf(noTotal, 'Business Analyst').reason)
  && /; model said 35\]$/.test((holdOf(otherTotal, 'Business Analyst') || {}).reason || ''),
  'fit-gate reason: no "model said" when the model gave no total (never "undefined"); "model said 35" when it differs');

// 4c. score-v7: skills and domain guidance per track (the SALES roles of 7 Nov got 0 skills: "no skills listed")
const sp_ = read('build_scoring_prompt.js').replace('//@helpers', helpers);
const prompt = tr => new Function('$input', '$', sp_)(one({ company: 'Mirage Pay', linkedin_name: 'Mirage Pay', domain: 'miragepay.example', market: 'UAE', candidates: [], startup: false,
  postings: [posting('mp:30', tr === 'SALES' ? 'Account Manager' : 'Product Manager', 'Own the commercial success of partner accounts.', { track: tr, job_market: 'UAE' })] }), n => one(n === 'Config' ? C : {}))[0].json.llm_body.messages[1].content;
const pSales = prompt('SALES'), pProd = prompt('PRODUCT');
ok(/TRACK GUIDANCE/.test(pSales) && /mp:30 \(Sales \/ Account Management\): skills that count: B2B account management, the full sales cycle, new business won, CRM \(HubSpot, Salesforce\), C-suite and senior client work, revenue and conversion results/.test(pSales),
  'SALES posting: the prompt lists B2B account management, the full sales cycle, CRM (HubSpot), C-suite clients and revenue results as matching skills');
ok(/mp:30 \(Product Management\): skills that count: data analysis/.test(pProd), 'PRODUCT posting: its own guidance');
const skillsGuide = C.rubric.find(k => k.key === 'skills_overlap').guide;
ok(!/Zero if the posting lists no skills/.test(skillsGuide) && /duties/.test(skillsGuide) && /Zero only if the posting states neither requirements nor duties/.test(skillsGuide),
  'skills_overlap counts the duties\' skills too: zero only when the posting states neither requirements nor duties');
ok(Object.keys(C.tracks).every(t => C.track_scoring[t] && C.track_scoring[t].skills && C.track_scoring[t].domain) && !/\d/.test(JSON.stringify(C.track_scoring).replace(/n8n|B2B/g, "")),
  'every track has skills and domain guidance, with no numbers in it (facts come only from the profile)');

// 5. Settings
ok(C.llm.temperature_score === 0 && Number.isInteger(C.llm.seed_score) && C.llm.providers.groq.seed === true, 'scoring runs at temperature 0 with a fixed seed (sent to Groq)');
ok(C.prompt_versions.score === 'score-v42' && C.prompt_versions.outreach === 'outreach-v18', 'prompt versions recorded as score-v42 (3 Dec: fit adjusted in code for eligibility, seniority and experience match, Tier A from 85, NL IND sponsor check, Ireland salary floor, Gulf sales share, hire-from-abroad boost; 2 Dec: Market focus, candidates for the planner, top-up, company limit, freshness bands, queue order, backlog run, inbox wording; 29 Nov: Mgr/Snr/Sr titles, company taglines, low pay note, location from country codes and job text, open check after a LinkedIn block; 28 Nov pm3: legal name from a UK company\'s own website for the sponsor match; 27 Nov pm2: GRC titles at consulting targets, Fit set by me, picks checked on their own board, UK sponsor matching v2; 27 Nov pm: agency cap for a posting naming another employer, light run, open check order; 27 Nov: range on senior titles, picks re-scored; 20 Nov: residence or work permit in any visa market, on-site place from the text, agencies never new targets, picks need job text, UK day rates, bonus figures not pay; score-v33, 19 Nov eve: Refresh notes link and notes.md When lines; score-v32:  company search also for failed careers checks, Expired for every closed posting, open check falls back to company pages, one pay format and text clean-up; score-v31, 19 Nov pm: LinkedIn company search trial, weekly recheck of blocked targets; score-v30, 19 Nov: open check, 10 picks, leader titles, written-language hold, split replies; outreach-v18: Hunter 404 not found, tagline contacts; score-v29 Batch F: eight more careers systems, a browser reader; score-v28, 18 Nov pm: consulting SAP, SOC, security and compliance titles skipped; outreach-v17: opening line kept, names spelt as in the profile; earlier 18 Nov fixes: Account Executive is SALES, V.I.E. held, three agencies; score-v26 Batch C3: waiting overflow, checks before choosing, agencies, manager titles, contact titles, Gemini for drafts only; score-v25: Groq daily budget; score-v24 misplaced flags, security clearance; before that Batch C2: title rules, ages, reposted, the useful part of a description, research load, Holds hygiene; score-v22: role-first path for source roles; score-v21: job sources: alert emails, Apify, JSearch, LinkedIn search; score-v20: careers sites read directly; score-v18: new track keywords, exact SALES list, consulting titles, tech companies and tools in ranking, Oman; score-v17: SALES after other tracks, US residence held, new GTM/BA titles, 11 searches with a cut order; score-v16: job-ID links, track priority, SDR/BDR excluded, SALES cap, GTM discovery, current employer, years asked of you; score-v15: junior enterprise titles usable in the board check, cap 12, Serper balance; score-v14: contact in the role\'s market, board check skips unusable roles, Pinpoint first-seen; score-v13: UK sponsor check) and outreach-v13 (Oman currency and wording; outreach-v12: the template note names the company; outreach-v11: alumni schools by market, a second school; outreach-v10: follow-up drafts, alumni notes; outreach-v9: the role\'s own proof point, checked; outreach-v8: no visa or sponsorship)');
const pick = read('llm_pick.js').replace('//@helpers', helpers).replace(/__STEP__/g, 'draft');   // C3: Gemini is in the draft step only
const req = slot => new Function('$input', '$', pick)(one({ llm_body: { temperature: 0, seed: 7, messages: [] }, llm_tried: slot === 'gemini' ? ['groq'] : [] }), n => one(n === 'Config' ? C : {}))[0].json.llm_request;
ok(req('groq').seed === 7 && !('seed' in req('gemini')), 'the seed goes to Groq only (Gemini slot: seed: false)');

// 6. No node redeclares a helper name (the build pastes the helpers into each node; a clash is a syntax error)
{ const names = [...helpers.matchAll(/^const (\w+)/gm)].map(m => m[1]);
  const dir = new URL('../src/nodes/', import.meta.url);
  const clashes = fs.readdirSync(dir).filter(f => f !== '_helpers.js' && f.endsWith('.js')).flatMap(f => { const src = fs.readFileSync(new URL(f, dir), 'utf8');
    return src.includes('//@helpers') ? [...src.matchAll(/^\s*(?:const|let|function)\s+(\w+)/gm)].map(m => m[1]).filter(n => names.includes(n)).map(n => f + ': ' + n) : []; });
  ok(!clashes.length, 'no node redeclares a helper name' + (clashes.length ? ': ' + clashes.join(', ') : '')); }

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
