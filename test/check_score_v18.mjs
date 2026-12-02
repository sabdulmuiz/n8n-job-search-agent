// Checks score-v18 (Batch A, 15 Nov 2026): new track keywords, the consulting-sector rule, SDR words, the senior hold for account
// managers, Hindi, graduate exclusions, ranking (tech/startup company, tool tags) and Oman. Fictional titles and companies only.
// Usage: node test/check_score_v18.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-15', toMillis: () => Date.now() };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
C.dream_targets = ['Nimbus Labs'];
const helpers = read('_helpers.js');
const H = (body, args = {}) => new Function('$', 'A', helpers + '\n' + body)(n => one(n === 'Config' ? C : {}), args);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const ALL = Object.keys(C.tracks);
const track = (title, sector) => H('const t = trackFromText(A.t, "", A.p, A.s); return t ? t.track : ""', { t: title, p: ALL, s: sector || '' });

// 1. New keywords per track
const expect = {
  STRAT: ['Associate Consultant', 'Consulting Analyst', 'Consulting Associate', 'Business Consultant', 'Management Consultant', 'Strategy Consultant',
    'Transformation Analyst', 'Advisory Analyst', 'Advisory Associate', 'Deals Analyst', 'AI Strategy Associate', 'AI Transformation Analyst'],
  GTM: ['GTM Systems Analyst', 'Revenue Systems Specialist', 'Sales Systems Analyst', 'Marketing Automation Specialist', 'Growth Analyst',
    'Associate Solutions Engineer', 'Associate Solutions Consultant', 'CRM Consultant', 'HubSpot Consultant', 'Salesforce Consultant',
    'Salesforce Functional Consultant', 'CRM Functional Consultant', 'RevOps Consultant', 'AI Automation Specialist', 'AI Operations Analyst',
    'AI Implementation Specialist', 'AI Solutions Associate', 'AI Agent Builder', 'AI Agents Specialist', 'Agentic Workflows Analyst',
    'Workflow Automation Specialist', 'AI Deployment Associate', 'AI Adoption Specialist', 'AI Enablement Analyst', 'Partnerships Executive'],
  BA: ['Data Associate', 'Data Consultant', 'Technology Consultant', 'Technology Analyst', 'Risk Advisory Associate', 'Junior Data Engineer',
    'Associate Data Engineer', 'AI Analyst'],
  PRODUCT: ['AI Product Analyst']
};
for (const [t, titles] of Object.entries(expect)) {
  const wrong = titles.filter(x => track(x) !== t).map(x => `${x} -> ${track(x) || 'none'}`);
  ok(!wrong.length, `${t}: ${titles.length} new titles match${wrong.length ? ' (not: ' + wrong.join(', ') + ')' : ''}`);
}
ok(!C.tracks.STRAT.includes('operations associate') && track('Partner Operations Associate') === '', 'STRAT: "operations associate" removed; Partner Operations Associate has no track');
ok(['Forward Deployed Engineer', 'Deployment Strategist', 'Data Engineer', 'Risk Consultant'].every(x => track(x) === ''), 'not added: forward deployed, deployment strategist, plain data engineer, risk consultant');
ok(C.tracks.SALES.join('|') === 'account manager|key account manager|corporate account manager|account management specialist|account executive|business development manager|saas sales|tech sales'
  && !C.tracks.SALES.includes('partnerships executive'), 'SALES is exactly the 8 titles; partnerships executive moved to GTM');
ok(track('Sales Executive') === '' && track('Partnerships Manager') === '' && track('Key Account Manager') === 'SALES', 'Sales Executive is no longer SALES; Key Account Manager is');

// 2. Consulting sector: plain consultant / analyst / associate titles
const CS = 'Business & Management Consulting';
ok(track('Consultant', CS) === 'STRAT' && track('Analyst', CS) === 'STRAT' && track('Associate', CS) === 'STRAT', 'consulting sector: plain Consultant, Analyst, Associate are STRAT');
ok(track('Technology Risk Consultant', CS) === 'BA' && track('Data & Analytics Associate', CS) === 'BA' && track('Risk Consultant', CS) === 'BA', 'consulting sector: technology, data or risk words give BA');
ok(track('Salesforce Analyst', CS) === 'GTM' && track('RevOps Associate', CS) === 'GTM' && track('CRM Associate', CS) === 'GTM', 'consulting sector: CRM, Salesforce, HubSpot or RevOps words give GTM');
ok(['Consulting Manager', 'Associate Director', 'Principal Consultant', 'Lead Analyst', 'Associate Partner'].every(x => track(x, CS) === ''), 'consulting sector: manager, director, principal, lead and partner titles get no track');
ok(track('Senior Consultant', CS) === 'STRAT' && H('return yearsIn("Senior Consultant. You have 6+ years of experience.").n') === 6 && H('return seniorityPoints("Senior Consultant", NaN, 25).cap_b'), 'Senior Consultant is STRAT and goes through the years rule');
ok(track('Consultant', 'Software') === '' && track('Analyst', '') === '' && track('Consultant', 'IT Consultancy') === 'STRAT', 'outside a consulting sector plain titles get no track; "Consultancy" counts');
ok(H('return titleTrack("Associate", ["STRAT"], A.s)', { s: CS }) === 'STRAT' && H('return titleTrack("Associate", ["STRAT"], "Fintech")') === '', 'titleTrack (filter and board check) uses the sector too');

// 3. SDR words, senior hold, languages, exclusions
ok(['Sales Representative', 'Inside Sales Associate', 'Sales Rep (UK)'].every(x => H('return sdrTitle(A.t)', { t: x })), 'SDR/BDR words: sales representative, sales rep, inside sales');
ok(!H('return seniorHold("Senior Account Manager", ["SALES"])') && !H('return seniorHold("Sr Account Manager", ["SALES"])') && H('return seniorHold("Lead Account Manager", ["SALES"])'),
  'account manager senior hold: senior and sr removed, lead kept');
ok(!H('return languageCheck("Fluent Hindi is required.").required.length') && C.languages_spoken.includes('Hindi'), 'Hindi is spoken: a Hindi requirement is not held');
ok(['Graduate Training Scheme - Analyst', 'Graduate Development Programme', 'Rotational Program Associate', 'Commercial Rotational Programme'].every(x => H('return excludedTitle(A.t)', { t: x }))
  && !H('return excludedTitle("Associate Product Manager (Rotational Program)")'), 'excluded: graduate training/development, rotational program(me); the APM exception kept');

// 4. Ranking: SALES last, tier, tech company, track priority, fit, tools
const row = (id, o) => ({ job_id: id, track: 'BA', tier: 'B', fit_score: 70, market_rank: 0, age_days: 1, company: 'Acme ' + id, ...o });
const order = rows => H('return A.r.slice().sort(byRolePriority).map(x => x.job_id).join(",")', { r: rows });
ok(order([row('a', { track: 'GTM' }), row('b', { track: 'STRAT', startup: true })]) === 'b,a', 'same tier: a startup STRAT role ranks before a GTM role at a non-tech company');
ok(order([row('a', { track: 'GTM' }), row('b', { track: 'BA', company: 'Nimbus Labs' }), row('c', { track: 'BA', favoured: 1 })]).startsWith('b,c') || order([row('a', { track: 'GTM' }), row('b', { track: 'BA', company: 'Nimbus Labs' }), row('c', { track: 'BA', favoured: 1 })]).startsWith('c,b'),
  'a dream target and a favoured sector count as tech companies');
ok(order([row('a', { tier: 'B', startup: true }), row('b', { tier: 'A' })]) === 'b,a' && order([row('a', { track: 'SALES', tier: 'A', startup: true }), row('b', { tier: 'B' })]) === 'b,a',
  'tier before tech company; SALES last whatever the tier or company');
ok(order([row('a', { tools: ['SQL'] }), row('b', { tools: ['SQL', 'Python', 'Tableau'] })]) === 'b,a' && order([row('a', { fit_score: 80, tools: [] }), row('b', { fit_score: 70, tools: ['SQL', 'Python'] })]) === 'a,b',
  'same fit: more tools first; tools never beat a higher fit');
ok(H('return byContactPriority(A.a, A.b)', { a: row('a', { startup: true }), b: row('b', {}) }) < 0, 'Hunter and drafts use the same tech-company order');
const tools = H('return toolsIn("We use Salesforce, HubSpot and dbt; SQL and Python a plus, Power BI or Tableau. Clay and n8n for automations. Snowflake, Databricks.")');
ok(tools.length === 10 && !H('return toolsIn("We sell sequel products and pythons")').length, `tool tags: all 10 found (${tools.join(', ')}); whole words only`);
const filt = read('build_run_output.js');
ok(/Tools named: /.test(filt) && /tools: toolsIn/.test(read('score_gates.js')), 'Pipeline Notes name the tools; Score Gates records them');

// 5. Oman
ok(H('return marketInfo("Muscat, Oman", false).market') === 'Oman' && H('return marketInfo("Sohar", false).market') === 'Oman', 'Muscat and Sohar are Oman');
ok(C.market_priority.join(',') === 'UAE,Saudi Arabia,UK,Ireland,Qatar,Oman,Netherlands,Pakistan,Remote,Other', 'market priority with Oman after Qatar');
const nat = C.eligibility_rules.nationals_only.map(s => new RegExp(s, 'i'));
ok(['Omani nationals only', 'This is an Omanisation role', 'Only open to Omani nationals', 'Omani nationality is required'].every(t => nat.some(r => r.test(t))), 'nationals-only: Omani nationals and Omanisation roles held');
ok(C.currency.Oman === 'OMR' && C.currency.UAE === 'AED' && C.currency.Qatar === 'QAR' && C.pipeline_values.markets.includes('Oman'), 'Oman: drafts use OMR fixed figures (outreach-v17); Market value in Pipeline');
const dp = read('build_draft_prompt.js');
ok(/\(CFG\.currency \|\| \{\}\)\[p\.market\]/.test(dp), 'drafts convert only for a market listed in currency');

// score-v19: exclusions and "product" titles
ok(['Forward Deployed Engineer, Agentic AI', 'Deployment Strategist', 'GTM Recruiter', 'Talent Acquisition Partner', 'Talent Partner, GTM', 'Technical Recruiter'].every(x => H('return excludedTitle(A.t)', { t: x })),
  'excluded from every track: forward deployed, deployment strategist, recruiter, talent acquisition, talent partner');
ok(track('Product Lead, Agentic Payments Platform') === '' && track('Product Manager, AI Agents') === 'PRODUCT' && track('AI Product Manager, Agentic Workflows') === 'PRODUCT',
  'a product title never takes GTM through the AI words: PRODUCT or nothing');
ok(H('return titleTrack("Product Lead, Agentic Payments", ["GTM"], "")') === '' && track('Agentic Workflows Analyst') === 'GTM' && H('return titleTrack("Product Line RevOps Analyst", ["GTM"], "")') === 'GTM',
  'without "product" the AI words still give GTM; a product title with a non-AI GTM word stays GTM');
ok(!H('return contactRegionWhy("Sales lead, MENA", "Oman", "", "")') && !H('return contactRegionWhy("GCC Partnerships", "Oman", "", "")'), 'a MENA or GCC contact covers Oman');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
