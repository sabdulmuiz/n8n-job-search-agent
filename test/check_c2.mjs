// Checks the score-v23 (Batch C2) rules, outside n8n, on made-up companies and people: title rules (engineer, architect, grad,
// consulting tax/audit), ages that are not years of experience, a learning budget that is not a salary, company aliases and
// job aggregators, names from a careers page, the useful part of a description, Holds grouping and links, LinkedIn "Reposted",
// Companies House states (converted-closed is Check), the Companies House-first sponsor match, discovery's daily and weekly
// searches, the Bayt sender domain, the research-load rules and the recruiter fallback.  Usage: node test/check_c2.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-17T07:45:00Z');   // a Tuesday
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-17', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-17'; C.dry_run = false;
const HELP = read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js');
const H = new Function('$', HELP + `\nreturn { excludedTitle, consultingSkip, titleTrack, yearsIn, salaryOf, aliasOf, isAggregator, nameFromText, usefulText, holdLinks,
  byRolePriority, srcPriority, srcReposted, parseLinkedInJob, chVerdict, chRank };`)(n => one(n === 'Config' ? C : {}));
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })), last: () => ({ json: arr[arr.length - 1] }) });
const run = async (file, nodes, input = [{}], cfg = C) => {
  const s = read(file).replace('//@helpers', read('_helpers.js')).replace('//@careers', read('_careers.js')).replace('//@sources', read('_sources.js'));
  return (await new AsyncFn('$', '$input', '$runIndex', s)(n => { if (!(n in nodes) && n !== 'Config') throw new Error('node not run: ' + n); return items(n === 'Config' ? [cfg] : nodes[n]); },
    items(input), 0)).map(i => i.json);
};
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// ---- 1. title rules ----
const ex = t => H.excludedTitle(t);
ok(['Solutions Architect', 'Data Architect', 'Software Engineer', 'Sales Engineer', 'Support Engineers'].every(t => ex(t)), 'architect and engineer titles are excluded');
ok(['GTM Engineer', 'Go-to-Market Engineer', 'RevOps Engineer', 'Associate Solutions Engineer', 'Junior Data Engineer', 'Associate Data Engineer', 'Analytics Engineer'].every(t => !ex(t)),
  'your engineer titles are kept (GTM, Go-to-Market, RevOps, Associate Solutions, Junior/Associate Data, Analytics Engineer)');
ok(ex('Grad Analyst - Commercial') && ex('Graduate Programme (Strategy)'), '"Grad" is excluded like a graduate programme');
ok(H.consultingSkip('Tax Consultant', 'Consulting') && H.consultingSkip('Audit Associate', 'Professional services consulting') && H.consultingSkip('Assurance Analyst', 'Consulting'),
  'consulting targets: tax, audit and assurance titles are skipped');
ok(!H.consultingSkip('Tax Analyst', 'Fintech') && H.titleTrack('Technology Consultant', Object.keys(C.tracks), 'Consulting') !== '' && H.titleTrack('Audit Associate', Object.keys(C.tracks), 'Consulting') === '',
  'outside consulting the words do nothing; at a consulting target a technology consultant keeps a track and an audit associate gets none');

// ---- 2. years and salary ----
ok(H.yearsIn('Requirements: you must be 18 years or over and hold a driving licence.').n === 0 && H.yearsIn('Applicants must be aged 21 years or older.').n === 0, 'an age ("be 18 years or over") is not experience');
ok(H.yearsIn('Requirements: 3 years of experience in sales operations. You must be 18 years or over.').n === 3, 'the years of experience next to an age still count');
ok(!/2,000|2000/.test(H.salaryOf('Benefits: £2,000 annual learning budget, private health cover.') || ''), 'a learning budget is not the salary');
ok(/45,000/.test(H.salaryOf('Salary: £45,000 per annum plus bonus. £1,000 home office budget.') || ''), 'the salary next to a budget is still read');

// ---- 3. names, aliases, aggregators ----
ok(H.aliasOf('BDO UK', ['BDO', 'Fable Bank']) === 'BDO' && H.aliasOf('BDO UK LLP', ['BDO']) === 'BDO' && H.aliasOf('Amazon Web Services (AWS)', ['Amazon']) === 'Amazon',
  'aliases: "BDO UK" and "BDO UK LLP" are BDO; Amazon Web Services is Amazon');
ok(H.aliasOf('Bdo Digital', ['BDO']) === 'Bdo Digital', 'a different company that starts with the name stays itself');
ok(H.isAggregator('Jobgether') && H.isAggregator('Lensa') && !H.isAggregator('Fable Bank'), 'job aggregators are recognised');
ok(H.nameFromText('masterworksco', 'Business Analyst - Master-Works | Careers') === 'Master-Works' && H.nameFromText('acmeanalytics', 'GTM Engineer @ Acme Analytics') === 'Acme Analytics',
  'a careers page names the company ("Master-Works", "Acme Analytics"), not the slug');

// ---- 4. the useful part of a description ----
const desc = 'Fable Bank is a bank. '.repeat(10) + '\nAbout us\n' + 'We love culture. '.repeat(80) + '\nResponsibilities\nOwn the revenue dashboards in SQL.\nRequirements\n2+ years in analytics.\nBenefits\n' + 'Free lunch. '.repeat(80);
const u = H.usefulText(desc, 6000);
ok(/Own the revenue dashboards/.test(u) && /2\+ years in analytics/.test(u) && !/Free lunch/.test(u) && !/We love culture/.test(u), 'usefulText keeps responsibilities and requirements, drops about-us and benefits');
ok(H.usefulText('x'.repeat(9000), 6000).length === 6000, 'usefulText stops at the limit');

// ---- 5. Holds: grouped rows and their links ----
const row = { Company: 'Fable Bank', Stage: 'filter', 'Job Link': 'https://jobs.example/1', Reason: 'Date unknown: 3 roles (A; B; C). Date unknown: check yourself. Links: https://jobs.example/1 https://jobs.example/2 https://jobs.example/3' };
ok(JSON.stringify(H.holdLinks(row)) === JSON.stringify(['https://jobs.example/1', 'https://jobs.example/2', 'https://jobs.example/3']), 'holdLinks reads every link of a grouped Holds row');
ok(H.holdLinks({ 'Job Link': 'https://jobs.example/9', Reason: 'Too old (posted 2026-10-01).' }).length === 1, 'a one-role row has its own link only');

// ---- 6. LinkedIn "Reposted" ----
const liPage = ago => `<h1 class="top-card-layout__title">Revenue Analyst</h1><span class="posted-time-ago__text">${ago}</span><div class="show-more-less-html__markup">Own the forecast.</div>`;
ok(H.parseLinkedInJob(liPage('Reposted 2 days ago')).reposted === true && H.parseLinkedInJob(liPage('2 days ago')).reposted === false, 'a LinkedIn page that says "Reposted" is flagged');
ok(H.srcReposted({ postedAgo: 'Reposted 1 week ago' }) && H.srcReposted({ isReposted: true }) && !H.srcReposted({ postedAgo: '3 days ago' }), 'Apify items: a repost field or "Reposted" text');
const base = { track: 'GTM', tier: 'A', fit_score: 80, market_rank: 0, age_days: 1, job_id: 'x' };
const sorted = [{ ...base, job_id: 'old', reposted: 1 }, { ...base, job_id: 'new' }, { ...base, job_id: 'b', tier: 'B' }].sort(H.byRolePriority).map(r => r.job_id);
ok(sorted.join() === 'new,old,b', 'a reposted role ranks after fresh roles of its tier (and before Tier B)');
const srcSorted = [{ title: 'Revenue Operations Analyst', company: 'A', description: 'x'.repeat(400), date_ms: NOW, reposted: true }, { title: 'Revenue Operations Analyst', company: 'B', description: 'x'.repeat(400), date_ms: NOW - 864e5 }].sort(H.srcPriority);
ok(srcSorted[0].company === 'B', 'role-first choice: a fresh role before a reposted one');

// ---- 7. Companies House states ----
ok(H.chVerdict('converted-closed', '', 'NF000001').status === 'Check' && H.chVerdict('liquidation', '', '01').status === 'No' && H.chVerdict('active', '', '02').status === 'Yes',
  'Companies House: converted-closed = Check, liquidation = No, active = Yes');
ok(H.chRank({ company_status: 'active' }) < H.chRank({ company_status: 'converted-closed' }), 'an active record is trusted before a closed one');
ok(H.chVerdict('closed-on', '', 'NF000002').status === 'Check' && H.chRank({ company_status: 'closed-on' }) === 2, 'Companies House: closed-on = Check, trusted last');
const SH = new Function('$', read('_helpers.js') + '\nreturn { sponsorFullKey };')(n => one(n === 'Config' ? C : {}));
ok(SH.sponsorFullKey('NORTHWIND MUTUAL SOCIETY,LIMITED(THE)') === SH.sponsorFullKey('The Northwind Mutual Society, Limited'),
  'a legal name ending "(THE)" matches the register name starting "The"');

// ---- 8. the Companies House-first brand match ----
const reqs = [{ key: 'rail tickets', kind: 'brand', q: 'Rail Tickets', brand_key: 'rail tickets', company: 'Rail Tickets',
  cands: [{ name: 'Railtickets.com Ltd', key: 'railtickets com', full: 'railtickets com limited', towns: ['London'], sw: 'A' },
          { name: 'Rail Tickets Limited', key: 'rail tickets', full: 'rail tickets limited', towns: ['Leeds'], sw: 'A' },
          { name: 'Rail Tickets Ltd', key: 'rail tickets', full: 'rail tickets limited', towns: ['London'], sw: 'B' }] },
  { key: 'glowfin', kind: 'brand', q: 'Glowfin', brand_key: 'glowfin', company: 'Glowfin', cands: [{ name: 'Glowfin Holdings Ltd', key: 'glowfin holdings', full: 'glowfin holdings limited', towns: ['Bristol'], sw: 'A' }] }];
const chItems = [{ items: [{ title: 'RAIL TICKETS LIMITED', company_number: '0001', company_status: 'active', address: { locality: 'Leeds' } },
                            { title: 'RAIL TICKETS (OLD) LIMITED', company_number: '0002', company_status: 'dissolved', address: { locality: 'London' } }] },
                 { items: [{ title: 'GLOWFIN LIMITED', company_number: '0003', company_status: 'active', address: { locality: 'Bristol' } }] }];
const picks = await run('sponsor_ch_pick.js', { 'Build CH Searches': reqs }, chItems);
ok(picks[0].legal === 'Rail Tickets Limited' && picks[0].town === 'Leeds' && picks[0].town_ok, 'Companies House first: the live company\'s legal name and town pick the register name (Leeds, not the B-rated London one)');
ok(!picks[1].legal && /GLOWFIN LIMITED \(Bristol\)/.test((picks[1].ch_names || []).join()), 'no register name with that legal name: no match, and Companies House\'s name is kept for Notes');

// ---- 9. discovery: daily and weekly searches ----
const qs = async day => (await run('discovery_build.js', {}, [{}], { ...C, today: day, discovery: { ...C.discovery, enabled: true } })).filter(x => x.q).length;
const tue = await qs('2026-11-17'), mon = await qs('2026-11-16');
ok(tue === 4 && mon === 12, `discovery: 4 searches on a weekday (Gulf boards for UAE and Saudi, GTM boards, Oman), all 12 on Monday (got ${tue} and ${mon})`);

// ---- 10. Bayt: any sender at bayt.com ----
const plan = (await run('sources_plan.js', { 'Apify Usage': [{}], 'Apify Run List': [{}], 'Read Sources State': [{}] }, [{}], { ...C, sources: { ...C.sources, enabled: true, apify: { enabled: false }, jsearch: { enabled: false }, linkedin: { enabled: false }, alerts: { ...C.sources.alerts, enabled: true } } }).catch(e => [{ plan: { mail: [], err: e.message } }]))[0].plan || {};
const bayt = (plan.mail || []).find(m => m.sender === 'Bayt');
ok(bayt && /\$search=/.test(bayt.url) && decodeURIComponent(bayt.url).includes('from:bayt.com'), 'Bayt alerts: one Outlook search for any sender at bayt.com' + (plan.err ? ` (${plan.err})` : ''));

// ---- 11. role-first contacts: a recruiter only when no one in the team qualifies ----
const state = { company: 'Fable Bank', linkedin_name: 'Fable Bank', postings: [{ url: 'https://jobs.example/r1', location: 'Dubai, UAE' }],
  roles_out: [{ tier: 'A', track: 'GTM', market: 'UAE', role: 'Revenue Operations Analyst', job_link: 'https://jobs.example/r1' }], candidates_out: [], contact_needed: [], stats: {}, rf_search: { q: 'x' } };
const res = organic => run('rf_contact_pick.js', { 'RF Contact Search Build': [state], 'Serper RF Contact Search': [{ organic }] });
const recruiter = { title: 'Mona Saleh - Talent Acquisition Partner - Fable Bank | LinkedIn', subtitle: 'Talent Acquisition Partner · Fable Bank', snippet: 'Dubai, United Arab Emirates', link: 'https://ae.linkedin.com/in/mona-saleh-1' };
const lead = { title: 'Omar Haddad - RevOps Lead - Fable Bank | LinkedIn', subtitle: 'RevOps Lead · Fable Bank', snippet: 'Dubai, United Arab Emirates', link: 'https://ae.linkedin.com/in/omar-haddad-2' };
const r1 = (await res([recruiter, lead]))[0].roles_out[0], r2 = (await res([recruiter]))[0].roles_out[0];
ok(r1.contact_name === 'Omar Haddad' && r2.contact_name === 'Mona Saleh' && /recruiter/.test(r2.contact_rung), 'the team lead first; a recruiter in the market when no one in the team qualifies');
const r3 = (await res([{ ...recruiter, snippet: 'London, United Kingdom', subtitle: 'Talent Acquisition Partner · Fable Bank' }]))[0].roles_out[0];
ok(!r3.contact_name, 'a recruiter outside the role\'s market is not the contact');

// ---- 12. the weekly Holds archive: due on live runs on weekly_day (Monday) only ----
{
  const BRO = { 'Build Run Output': [{ write: true, holds_update: [] }] };
  const C2 = JSON.parse(JSON.stringify(C)); C2.sponsor_check.files_dir = '/tmp/x';
  const tue = await run('holds_rows_upd.js', BRO, [{}], C2);
  const mon = await run('holds_rows_upd.js', BRO, [{}], { ...C2, today: '2026-11-16' });
  const dry = await run('holds_rows_upd.js', BRO, [{}], { ...C2, today: '2026-11-16', dry_run: true });
  ok(!tue.length && mon.length === 1 && mon[0].archive === true && !dry.length, 'Holds archive: due on a Monday live run, not on a Tuesday or a dry run');
}
console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
