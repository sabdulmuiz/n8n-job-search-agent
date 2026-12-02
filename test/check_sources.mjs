// Checks the job sources (Batch C, score-v21) outside n8n: alert email parsing (made-up emails in each site's layout),
// LinkedIn's public search page, the plan (Apify budgets and the $4.50 stop, fallbacks, JSearch caps, LinkedIn's day),
// merging duplicates across sources, the LinkedIn stop rule, and Sources Done (details, Pipeline duplicates, health, counters).
// Usage: node test/check_sources.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-16T07:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-16', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-16'; C.sources.linkedin.pause_s = [0, 0]; C.careers_sites.pause_ms = 0; C.dry_run = false;
const H = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js') +
  '\nreturn { alertCards, parseLiSearch, srcCleanLink, srcJobKey, srcDrop, liSearchUrl, srcCycleStart, srcPriority };')(n => one(n === 'Config' ? C : {}));
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const items = arr => ({ first: () => ({ json: arr[0], binary: undefined }), all: () => arr.map(j => ({ json: j })) });
const node = (file, vars = {}) => { let s = read(file).replace('//@helpers', read('_helpers.js')).replace('//@careers', read('_careers.js')).replace('//@sources', read('_sources.js'));
  for (const [k, v] of Object.entries(vars)) s = s.split(k).join(v); return new AsyncFn('$', '$input', s); };
const run = async (file, nodes, input = [{}], http = async () => ({ statusCode: 404, body: '' }), vars) =>
  (await node(file, vars).call({ helpers: { httpRequest: http, getBinaryDataBuffer: async () => Buffer.from(JSON.stringify(nodes.__state || {})) } },
    n => { if (!(n in nodes) && n !== 'Config') throw new Error('node not run: ' + n); return items(n === 'Config' ? [C] : nodes[n]); },
    { first: () => ({ json: input[0], binary: nodes.__state ? { data: {} } : undefined }), all: () => input.map(j => ({ json: j })) })).map(i => i.json);

// ---- alert emails (made-up companies, each site's layout) ----
const safe = u => `https://eur01.safelinks.protection.outlook.com/?url=${encodeURIComponent(u)}&data=05%7C02&reserved=0`;
const LI_MAIL = `<html><body><p>Your job alert for "GTM Engineer" OR "Revenue Operations"</p>
${[['4100000001', 'Revenue Operations Analyst', 'Sandstone Labs · Dubai, United Arab Emirates', '3 connections'], ['4100000003', 'Head of Revenue Operations', 'Big Corp · Riyadh, Saudi Arabia', 'Easy Apply']]
  .map(([id, t, cl, x]) => `<table><tr><td><a href="${safe('https://www.linkedin.com/comm/jobs/view/' + id + '/?trackingId=abc&refId=x')}"><img src="logo.png"></a></td></tr>
  <tr><td><a href="${safe('https://www.linkedin.com/comm/jobs/view/' + id + '/?trackingId=abc')}">${t}</a></td></tr><tr><td><p>${cl}</p></td></tr><tr><td><span>${x}</span></td></tr>
  <tr><td><a href="${safe('https://www.linkedin.com/comm/jobs/view/' + id + '/?x=1')}">View job</a></td></tr></table>`).join('')}
<a href="${safe('https://www.linkedin.com/comm/jobs/search?keywords=x')}">See all jobs</a><p>Manage job alerts · Help</p></body></html>`;
const li = H.alertCards(LI_MAIL, new RegExp(C.sources.alerts.senders[0].link, 'i'));
ok(li.length === 2 && li[0].title === 'Revenue Operations Analyst' && li[0].company === 'Sandstone Labs' && li[0].location === 'Dubai, United Arab Emirates'
  && H.srcCleanLink(li[0].link) === 'https://www.linkedin.com/jobs/view/4100000001/', 'LinkedIn alert: one card per job (its link is repeated), Safe Links unwrapped, "Company · Place" split');
const IN_MAIL = `<div><a href="${safe('https://pk.indeed.com/rc/clk/dl?jk=aa11bb22cc33dd44&from=ja&qd=x')}"><h2>Business Analyst</h2></a><div>Lotus Trading</div><div>Karachi</div>
<div>Rs 150,000 - Rs 200,000 a month</div><div>Easily apply</div><div>3 days ago</div></div>
<div><a href="${safe('https://pk.indeed.com/rc/clk/dl?jk=ee55ff66aa77bb88&from=ja')}"><h2>Quality Engineer</h2></a><div>Value Co</div><div>Hyderabad</div><div>1 day ago</div></div>`;
const ind = H.alertCards(IN_MAIL, new RegExp(C.sources.alerts.senders[1].link, 'i'));
ok(ind.length === 2 && ind[0].company === 'Lotus Trading' && ind[0].location === 'Karachi' && ind[0].ago_days === 3 && /Rs 150,000/.test(ind[0].salary)
  && H.srcCleanLink(ind[0].link) === 'https://pk.indeed.com/viewjob?jk=aa11bb22cc33dd44' && H.srcJobKey(H.srcCleanLink(ind[0].link)) === 'indeed:aa11bb22cc33dd44',
  'Indeed alert: title, company, place, salary and "3 days ago"; the link becomes viewjob?jk=');
const GT_MAIL = `<p>Latest jobs for you</p><a href="https://www.gulftalent.com/uae/jobs/commercial-analyst-660001?utm_source=alert&jwt=eyJhbGciOiJIUzI1NiJ9.SECRET.SIG"><b>Commercial Analyst</b></a>
<p>Gulf Bright Trading</p><p>Dubai, UAE</p><p>2 days ago</p><p>Easy Apply</p>`;
const gt = H.alertCards(GT_MAIL, new RegExp(C.sources.alerts.senders[2].link, 'i'));
ok(gt.length === 1 && gt[0].company === 'Gulf Bright Trading' && H.srcCleanLink(gt[0].link) === 'https://www.gulftalent.com/uae/jobs/commercial-analyst-660001' && !/jwt|SECRET/.test(H.srcCleanLink(gt[0].link)),
  'GulfTalent alert: the jwt sign-in token is never kept');
{ const gt2 = H.alertCards('<a href="https://www.gulftalent.com/qatar/jobs/commercial-analyst-660001?jwt=X.Y.Z"><b>Commercial Analyst</b></a><p>Gulf Bright Trading</p><p>Doha, Qatar</p><p>2 days ago</p>', new RegExp(C.sources.alerts.senders.find(x => /gulftalent/i.test(x.from || x.link || '')).link, 'i'));
  ok(gt2.length === 1 && gt2[0].title === 'Commercial Analyst' && gt2[0].company === 'Gulf Bright Trading' && gt2[0].location === 'Doha, Qatar', 'an alert card with no line break after its link: title, company and place stay apart'); }

// ---- LinkedIn's public search page ----
const card = (id, t, co, loc, d) => `<li><div class="base-card" data-entity-urn="urn:li:jobPosting:${id}"><a href="https://ae.linkedin.com/jobs/view/x-${id}?position=1"></a>
<h3 class="base-search-card__title">\n  ${t}\n</h3><h4 class="base-search-card__subtitle"><a>${co}</a></h4><span class="job-search-card__location">${loc}</span><time class="job-search-card__listdate" datetime="${d}">1 day ago</time></div></li>`;
const SEARCH = `<html><body><ul>${card('4100000005', 'Sales Operations Analyst', 'Oak Commerce', 'Dubai, United Arab Emirates', '2026-11-15')}${card('4100000006', 'Chef', 'Food Co', 'Dubai', '2026-11-15')}</ul></body></html>`;
const ls = H.parseLiSearch(SEARCH);
ok(ls.length === 2 && ls[0].id === '4100000005' && ls[0].company === 'Oak Commerce' && ls[0].date === '2026-11-15', 'LinkedIn search page: job ID, title, company, place, date');
ok(/f_TPR=r86400/.test(H.liSearchUrl(['GTM Engineer', 'RevOps'], 'United Arab Emirates', 24, [2, 4])) && /%22GTM%20Engineer%22%20OR%20RevOps/.test(H.liSearchUrl(['GTM Engineer', 'RevOps'], 'X', 24)), 'search link: past 24 hours, titles OR-ed');
ok(H.srcDrop({ title: 'Senior Director, Sales', market: 'UAE' }) && H.srcDrop({ title: 'Chef', market: 'UAE' }) === 'off-track' && H.srcDrop({ title: 'Sales Development Representative', market: 'UAE' })
  && !H.srcDrop({ title: 'Revenue Operations Analyst', market: 'UAE' }) && H.srcDrop({ title: 'Business Analyst', market: 'Other' }), 'kept: track titles in your markets; dropped: senior, off-track, SDR/BDR, Other');

// ---- the plan: Apify budgets, the $4.50 stop, fallbacks, JSearch, LinkedIn's day ----
const usage = (usd, start = '2026-11-15T00:00:00.000Z') => ({ data: { usageCycle: { startAt: start, endAt: '2026-12-14T23:59:59.999Z' }, totalUsageCreditsUsdAfterVolumeDiscount: usd } });
const plan = async (state, usd, runs = []) => (await run('sources_plan.js', { __state: state, 'Apify Usage': [usage(usd)], 'Apify Run List': [{ data: { items: runs } }] }))[0].plan;
const p1 = await plan({}, 0.2);
const liRuns = p1.apify.filter(a => a.kind === 'li');
ok(p1.mail.length === 5 && /from%2FemailAddress%2Faddress%20eq%20'jobalerts-noreply%40linkedin.com'/.test(p1.mail[0].url) && /\$search=/.test((p1.mail.find(m => m.sender === 'Bayt') || {}).url || ''),
  'alert emails: one search per sender over every folder; Bayt: any sender at bayt.com (score-v23)');
ok(liRuns.length === 2 && liRuns.reduce((n, r) => n + r.input.startUrls.length, 0) === 20 && liRuns[0].actor === 'alfalfa~linkedin-jobs-scraper' && liRuns[0].input.titleInclude.includes('revenue operations')
  && liRuns.every(r => r.input.maxJobs * r.input.startUrls.length * 0.0003 <= 0.17), 'Apify LinkedIn: all 20 alert searches (two runs), titles on your tracks, within the day\'s share of $2.50');
ok(p1.apify.filter(a => a.kind === 'indeed').length === 1 && ['UK', 'UAE', 'Saudi Arabia'].includes(p1.apify.find(a => a.kind === 'indeed').market) && p1.apify.find(a => a.kind === 'indeed').input.incrementalMode === true
  && p1.apify.find(a => a.kind === 'indeed').input.postedDays === 3 && JSON.parse(p1.apify.find(a => a.kind === 'indeed').input.query).length === 8,
  'Apify Indeed (C3): one country a run (UK, UAE, Saudi Arabia in turn), 3 days, incremental, several queries');
ok(p1.jsearch.length === 2 && /\/search-v2\?query=.*country=gb&language=en&date_posted=today/.test(p1.jsearch[0].url), 'JSearch: two a day, country set, English, today');
ok(p1.li.search_left === 12 && p1.li.job_left === 20, 'LinkedIn: 12 search pages and 20 job pages a day (score-v22)');
const p2 = await plan({}, 4.5), p2b = await plan({}, 4.48);
ok(!p2.apify.length && p2.notes.some(n => /reached/.test(n)) && p2b.apify.reduce((n, a) => n + a.est_usd, 0) <= 0.02 + 1e-9, 'Apify: nothing runs at the $4.50 stop, and a run near it stays under it');
const p3 = await plan({ apify: { li_fail: 2, indeed_zero: { UK: 2 } } }, 0.2);
ok(p3.apify.some(a => a.kind === 'li_fallback' && a.actor === 'curious_coder~linkedin-jobs-scraper') && p3.apify.some(a => a.kind === 'indeed_fallback' && a.market === 'UK' && a.input.maxItems <= 10)
  && !p3.apify.some(a => a.kind === 'indeed_fallback' && a.market === 'UAE'), 'fallbacks: curious_coder after 2 failed alfalfa runs; misceres for the UK only when it found nothing 2 runs in a row');
const p4 = await plan({}, 0.2, [{ actId: 'e98XAu5rphu6by5Kh', startedAt: '2026-11-15T08:00:00Z', usageTotalUsd: 0.25 }]);
ok(!p4.apify.some(a => a.kind === 'li'), 'Apify LinkedIn: a day that already used its share (2 days of $2.50/30) runs nothing more');
const p5 = await plan({ jsearch: { cycle: '2026-11-15', count: 190, day: { date: '2026-11-15', n: 2 } }, li: { date: '2026-11-16', search: 3, job: 0, stopped: '2026-11-16: sign-in wall' } }, 0.2);
ok(!p5.jsearch.length && p5.li.search_left === 0 && p5.li.job_left === 0, 'JSearch stops at 190 this month; LinkedIn stays stopped for the day after a wall');
const p6 = await plan({ jsearch: { cycle: '2026-10-15', count: 190, day: { date: '2026-11-16', n: 1 } } }, 0.2);
ok(p6.jsearch.length === 1 && p6.jsearch_month === 0, 'JSearch: a new month (reset day 15) starts at 0; one left today');

// ---- Source Postings: merge across sources, read pages ----
const mailBody = v => ({ statusCode: 200, body: { value: v } });
const P = { ...p1, apify: [{ kind: 'li', label: 'G13 UAE' }, { kind: 'indeed', market: 'UAE', label: 'Indeed UAE' }], jsearch: [{ market: 'Gulf', title: 'strategy analyst', country: 'sa' }] };
const nodes = {
  'Plan Sources': [{ plan: P }],
  'Read Alert Mail': [mailBody([{ id: 'm1', receivedDateTime: '2026-11-16T05:00:00Z', body: { content: LI_MAIL } }]), mailBody([{ id: 'm2', receivedDateTime: '2026-11-16T04:00:00Z', body: { content: IN_MAIL } }]),
    mailBody([{ id: 'm3', receivedDateTime: '2026-11-16T03:00:00Z', body: { content: GT_MAIL } }]), mailBody([])],
  'Run Apify': [{ statusCode: 200, body: [{ id: '4100000001', title: 'Revenue Operations Analyst', companyName: 'Sandstone Labs', location: 'Dubai, United Arab Emirates', postedAgo: '5 hours ago',
      descriptionText: 'We need RevOps. '.repeat(30), jobPosterName: 'Rana Aziz', jobPosterTitle: 'Head of RevOps', jobPosterProfileUrl: 'https://ae.linkedin.com/in/rana-aziz-1', applyUrl: '' },
    { id: '4100000009', title: 'Data Analyst', companyName: 'Recent Co', location: 'Dubai', postedAgo: '1 day ago', descriptionText: 'SQL. '.repeat(80), applyUrl: 'https://recent.example/jobs/650?utm_source=li' }] },
    { statusCode: 200, body: [{ jobKey: 'cc99dd88ee77ff66', title: 'Revenue Operations Analyst', company: 'Sandstone Labs', location: 'Dubai, AE', locationFormatted: 'Dubai, United Arab Emirates', postedDate: '2026-11-15T00:00:00Z', description: 'Short.', canonicalUrl: 'https://ae.indeed.com/viewjob?jk=cc99dd88ee77ff66' }] }],
  JSearch: [{ statusCode: 200, headers: { 'x-ratelimit-requests-remaining': '150' }, body: { data: { jobs: [{ job_id: 'x1', job_title: 'Strategy Analyst', employer_name: 'Juniper Retail', job_city: 'Riyadh', job_country: 'SA',
    job_apply_link: 'https://juniper-retail.example/jobs/77', job_description: 'Strategy work. '.repeat(30), job_posted_at_datetime_utc: '2026-11-16T00:00:00Z' }] } } }]
};
const asked = [];
const pageHttp = async o => { asked.push(o.url);
  if (/indeed\.com/.test(o.url)) return { statusCode: 403, body: '<title>Just a moment...</title>' };
  if (/gulftalent\.com/.test(o.url)) return { statusCode: 200, body: `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'Commercial Analyst', datePosted: '2026-11-14', description: '<p>' + 'Pricing and margin analysis. '.repeat(20) + '</p>', jobLocation: { address: { addressLocality: 'Dubai', addressCountry: 'AE' } } })}</script>` };
  if (/juniper-retail/.test(o.url)) return { statusCode: 200, body: `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'Strategy Analyst', datePosted: '2026-11-13', description: 'Strategy. '.repeat(40) })}</script>` };
  return { statusCode: 404, body: '' }; };
const sp = (await run('sources_postings.js', nodes, [{}], pageHttp))[0];
const byT = t => sp.merged.find(m => m.title === t && (m.company !== 'Recent Co' || t !== 'Data Analyst'));
const sand = sp.merged.find(m => m.company === 'Sandstone Labs');
ok(sp.merged.filter(m => m.company === 'Sandstone Labs').length === 1 && sand.found_by.join() === 'LinkedIn alert,Apify LinkedIn,Apify Indeed' && sand.description.length > 300 && sand.poster.handle === 'rana-aziz-1'
  && sand.li_link === 'https://www.linkedin.com/jobs/view/4100000001/' && /indeed\.com\/viewjob/.test(sand.link), 'one role found three ways is merged: LinkedIn alert + Apify LinkedIn (by job ID) + Indeed (company, title, place); the job site link is the Job Link, LinkedIn kept apart');
ok(sp.merged.find(m => m.company === 'Recent Co').link === 'https://recent.example/jobs/650', 'a company link (Apify applyUrl) wins over LinkedIn as the Job Link');
ok(!sp.merged.some(m => /Head of Revenue|Quality Engineer/.test(m.title)) && Object.values(sp.stats.dropped).reduce((a, b) => a + b, 0) === 2 && sp.stats.dropped['off-track'] === 1, 'a head-of title (excluded) and an off-track card are dropped before any page is read');
const lotus = sp.merged.find(m => m.company === 'Lotus Trading'), gulf = sp.merged.find(m => m.company === 'Gulf Bright Trading'), jun = sp.merged.find(m => m.company === 'Juniper Retail');
ok(lotus && !lotus.description && sp.stats.pages_blocked.includes('pk.indeed.com') && gulf.description.length > 300 && gulf.date_source === 'gulftalent.datePosted (schema.org)',
  'pages: Indeed blocked (not retried), GulfTalent read from its page (text and date)');
ok(jun && jun.date_trusted && jun.date_ms === Date.parse('2026-11-13') && sp.jsRemaining === 150, "JSearch: the role's own page gives the date (never JSearch's); requests left read from RapidAPI");

// ---- LinkedIn Pages: search, job pages, the stop rule, Apify details for the rest ----
const LIP = fs.readFileSync(new URL('./fixtures/linkedin_job_page.html', import.meta.url), 'utf8');
const liAsked = [];
const liHttp = async o => { liAsked.push(o.url);
  if (/jobs\/search/.test(o.url)) return { statusCode: 200, body: SEARCH };
  if (/4100000005/.test(o.url)) return { statusCode: 200, body: '<html><head><title>Sign Up | LinkedIn</title></head><body>authwall</body></html>' };
  return { statusCode: 200, body: LIP }; };
const lnodes = { 'Plan Sources': [{ plan: { ...P, li: { search_left: 2, job_left: 8 }, apify_allow: { linkedin_details: 0.4 }, apify_headroom: 3 } }] };
const lp = (await run('sources_linkedin.js', lnodes, [sp], liHttp))[0];
ok(lp.li.search === 2 && lp.li.new === 1 && lp.merged.some(m => m.company === 'Oak Commerce' && m.found_by.join() === 'LinkedIn search') && !lp.merged.some(m => m.title === 'Chef'),
  'LinkedIn search (logged out): new on-track roles added, two search pages as allowed');
ok(/stopped|sign-in/.test(lp.li.stopped) && liAsked.filter(u => /jobs\/view/.test(u)).length === 1 && /4100000005/.test(liAsked.filter(u => /jobs\/view/.test(u))[0]),
  'the first sign-in wall stops LinkedIn for the day: no further page');
{ // a normal logged-out page carries "Sign in" links and script words: not a wall. A page with no job cards is one.
  const noisy = SEARCH.replace('<body', '<body><a href="https://www.linkedin.com/uas/login?trk=nav">Sign in</a><script>var captcha="authwall";</script><x');
  const asked2 = [];
  const lp2 = (await run('sources_linkedin.js', lnodes, [sp], async o => { asked2.push(o.url); return { statusCode: 200, body: /jobs\/search/.test(o.url) ? noisy : LIP }; }))[0];
  ok(lp2.li.search === 2 && !lp2.li.stopped && lp2.li.read >= 1, 'a normal page with Sign in links and "captcha" in its scripts does not stop LinkedIn');
  const lp3 = (await run('sources_linkedin.js', lnodes, [sp], async o => ({ statusCode: 200, body: '<html><head><title>LinkedIn</title></head><body><div>Please wait</div></body></html>' })))[0];
  ok(lp3.li.search === 1 && /no job cards/.test(lp3.li.stopped) && lp3.li.job === 0, 'a search page with no job cards stops LinkedIn for the day (no job page after it)');
}
ok(!lp.url && !lp.input, 'LinkedIn Pages no longer calls the details actor (score-v22: only the roles chosen for scoring, after Intake)');

// ---- Sources Done ----
const done = async (lpOut, details, pipeline = [], state = {}, dry = false) => { C.dry_run = dry;
  const r = (await run('sources_done.js', { 'Plan Sources': [{ plan: { ...P, state, jsearch_cycle: '2026-11-15', li: { used: { date: '2026-11-16', search: 0, job: 0, stopped: '' } }, apify_month: 0.2 } }],
    'LinkedIn Pages': [lpOut], 'Apify Details': [details], 'Read Pipeline': pipeline }))[0]; C.dry_run = false; return r; };
const det = { statusCode: 200, body: [{ jobId: '4100000005', title: 'Sales Operations Analyst', description: 'Sales ops in Salesforce. '.repeat(20), postedAgo: '10 hours ago', location: 'Dubai, United Arab Emirates' }] };
const d1 = await done(lp, det, [{ ID: 5, Company: 'Recent Co', Role: 'Data Analyst', 'Job Link': 'https://recent.example/jobs/650', Market: '' }]);
const oak = d1.discovered.find(d => d.company === 'Oak Commerce'), lot = d1.discovered.find(d => d.company === 'Lotus Trading');
ok(oak && !/Apify details/.test(oak.found_by) && /Full descriptions: \d+ of \d+ roles before Apify details/.test(JSON.stringify(d1.holds)) && d1.stats.desc.total >= 1,
  'Sources Done counts full descriptions and leaves the details actor to the roles chosen for scoring');
ok(lot && lot.alert_only && /Business Analyst at Lotus Trading/.test(lot.description), 'a role nobody could read keeps the alert email details (Notes say so later)');
ok(!d1.discovered.some(d => d.company === 'Recent Co') && d1.li_links.length === 1 && String(d1.li_links[0].id) === '5' && /4100000009/.test(d1.li_links[0].li_link), 'a role already in Pipeline is not added again; its LinkedIn link goes to that row');
ok(d1.run.src_li_alert === 1 && d1.run.src_apify_li >= 1 && d1.run.jsearch_month === 50 && d1.state.emails.m1 === '2026-11-16' && d1.state.li.stopped, 'Runs counts per source; JSearch month from RapidAPI (200 - 150); emails used and LinkedIn\'s stop saved');
const d2 = await done(lp, det, [], {}, true);
ok(!d2.state.emails || !d2.state.emails.m1, 'a dry run does not mark emails as used');
const zero = { ...lp, emailCount: { LinkedIn: 0, Indeed: 4 }, apifyRuns: [{ kind: 'li', label: 'G13', ok: true, n: 0 }] };
const d3 = await done(zero, {}, [], { health: { 'LinkedIn alerts': { zero: 1, recent: [9, 7, 0] } }, apify: { li_fail: 1 } });
ok(/LinkedIn alerts/.test(d3.run.sources_broken) && d3.state.apify.li_fail === 2 && d3.holds.some(h => /source broken: LinkedIn alerts/.test(JSON.stringify(h))), 'health: a busy source with nothing two runs in a row is "source broken"; alfalfa failures counted');

// ---- score-v22: role-first path ----
{ // ranking: SALES last whatever the tier, then the estimated tier, then a tech company, then track priority, then newest
  const R = [{ title: 'Account Executive', description: 'x'.repeat(400), company: 'A' }, { title: 'Senior Business Analyst', description: 'x'.repeat(400), company: 'B' },
    { title: 'Revenue Operations Analyst', description: 'x'.repeat(400), company: 'C' }, { title: 'Business Analyst', description: 'x'.repeat(400), company: 'D' }];
  const order = [...R].sort(H.srcPriority).map(r => r.company).join('');
  ok(order === 'CDBA', `role-first ranking: tier A first (a senior title with no years is B), GTM before BA, SALES last (${order})`);
}
{ // roles not scored on an earlier run come back while within 7 days and not in Pipeline
  const old = Date.parse('2026-11-05T00:00:00Z'), recent = Date.parse('2026-11-14T00:00:00Z');
  const waiting = [{ company: 'Waiting Co', title: 'Business Analyst', link: 'https://boards.greenhouse.io/waitco/jobs/111', date_ms: recent, market: 'UAE', found_by: 'Apify LinkedIn', description: 'y'.repeat(400) },
    { company: 'Old Co', title: 'Business Analyst', link: 'https://boards.greenhouse.io/oldco/jobs/222', date_ms: old, market: 'UAE', found_by: 'Apify LinkedIn' },
    { company: 'Tracked Co', title: 'Business Analyst', link: 'https://boards.greenhouse.io/tracked/jobs/333', date_ms: recent, market: 'UAE', found_by: 'Apify LinkedIn' }];
  const dw = await done(lp, {}, [{ ID: 7, Company: 'Tracked Co', Role: 'Business Analyst', 'Job Link': 'https://boards.greenhouse.io/tracked/jobs/333', Market: 'UAE' }], { waiting });
  ok(dw.stats.waiting_back === 1 && dw.discovered.some(d => d.company === 'Waiting Co') && !dw.discovered.some(d => /Old Co|Tracked Co/.test(d.company)) && /1 roles not scored on an earlier run came back/.test(JSON.stringify(dw.holds)),
    'roles not scored on an earlier run come back within 7 days (not when too old or already in Pipeline)');
}
const rfRole = (id, extra = {}) => ({ role_first: true, company: 'Sandstone Labs', title: 'Revenue Operations Analyst', li_link: `https://www.linkedin.com/jobs/view/${id}/`, link: `https://www.linkedin.com/jobs/view/${id}/`, description: 'short', alert_only: true, found_by: 'LinkedIn alert', date_source: 'alert email', ...extra });
const intakeItems = [{ company: 'Sandstone Labs', role_first: true, discovered: [rfRole('4200000001'), rfRole('4200000002', { description: 'z'.repeat(500), alert_only: false })], _intake: { holds: [], stats: {} } },
  { company: 'Board Co', discovered: [{ title: 'Business Analyst', link: 'https://boards.greenhouse.io/b/jobs/1' }] }];
const PS = { plan: { apify_allow: { linkedin_details: 0.4 }, apify_headroom: 3 } };
const rd = (await run('role_details.js', { 'Plan Sources': [PS] }, intakeItems))[0];
ok(/blueskyscraper~linkedin-job-details-scraper/.test(rd.url) && rd.input.jobUrls.length === 1 && /4200000001/.test(rd.input.jobUrls[0]) && rd.info.chosen === 2 && rd.info.full_before === 1,
  'details actor: only chosen roles still without a description (one of two here), within its budget');
const rd0 = (await run('role_details.js', { 'Plan Sources': [{ plan: { apify_allow: { linkedin_details: 0 }, apify_headroom: 3 } }] }, intakeItems))[0];
ok(!rd0.url && rd0.info.need === 1 && rd0.info.asked === 0, 'details actor: no budget today, no request');
const rdd = await run('role_details_done.js', { Intake: intakeItems, 'Role Details': [rd], 'Apify Details': [{ statusCode: 200, body: [{ jobId: '4200000001', description: 'RevOps in HubSpot and Salesforce. '.repeat(15), postedAgo: '2 days ago',
  jobPosterName: 'rana aziz', jobPosterProfileUrl: 'https://www.linkedin.com/in/rana-aziz-1', jobPosterTitle: 'Head of RevOps at Sandstone Labs' }] }] });
const filled = rdd[0].discovered[0];
ok(rdd.length === 2 && filled.description.length > 300 && !filled.alert_only && /Apify details/.test(filled.found_by) && filled.date_trusted && filled.poster.handle === 'rana-aziz-1'
  && rdd[0]._intake.role_details.full_after === 2 && /Descriptions: 2 of 2 roles chosen/.test(JSON.stringify(rdd[0]._intake.holds)) && !intakeItems[0].discovered[0].description.startsWith('RevOps'),
  'details fill the chosen role (text, date, poster); the descriptions line counts 2 of 2 full; other companies pass unchanged');
{ // Apify details failed: the chosen role still without text waits instead of being scored; a company left with no role drops out
  const one = [{ company: 'Sandstone Labs', role_first: true, discovered: [rfRole('4200000001')], _intake: { holds: [], stats: {}, role_first: { waiting: [] } } }, { company: 'Board Co', discovered: [] }];
  const r2 = (await run('role_details.js', { 'Plan Sources': [PS] }, one))[0];
  const out2 = await run('role_details_done.js', { Intake: one, 'Role Details': [r2], 'Apify Details': [{ statusCode: 402, body: { error: { message: 'Not enough credit' } } }] });
  ok(out2.length === 1 && out2[0].company === 'Board Co' && out2[0]._intake.role_first.waiting.length === 1 && /no job description yet \(Apify details failed\)/.test(JSON.stringify(out2[0]._intake.holds)),
    'details failed: the role waits for a later run (not scored from its alert card); its company is not researched today');
}
{ // contacts before scoring: the job posters only
  const post = (await run('rf_posters.js', {}, [{ company: 'Sandstone Labs', posting_posters: [{ handle: 'rana-aziz-1', name: 'Rana Aziz', headline: 'Head of RevOps at Sandstone Labs', job_id: '1' },
    { handle: 'other-rec', name: 'Omar Said', headline: 'Recruiter at Other Corp', job_id: '1' }, { handle: 'ex-one', name: 'Lea Moss', headline: 'Former Talent Partner, Sandstone Labs', job_id: '1' },
    { handle: 'ta-one', name: 'Sara Khan', headline: 'Talent Acquisition Specialist', job_id: '1' }] }]))[0];
  ok(post.candidates.length === 4 && post.candidates.filter(c => c.prescreen).map(c => c.handle).join() === 'rana-aziz-1,ta-one' && post.candidates.every(c => c.provided_by === 'posting') && post.need_next === false,
    'role-first contacts before scoring: job posters only (another company or a former job is not offered as fit)');
}
{ // one Google search after scoring, for Tier A only, capped per run
  const st = { company: 'Sandstone Labs', roles_out: [{ tier: 'A', track: 'GTM', market: 'UAE', role: 'Revenue Operations Analyst', job_link: 'https://x/1' }, { tier: 'B', track: 'BA', market: 'UAE', role: 'Business Analyst', job_link: 'https://x/2' }], stats: { serper_searches: 0 }, contact_needed: [] };
  const b0 = (await run('rf_contact_build.js', {}, [st], undefined, { '$runIndex': '0' }))[0];
  const b10 = (await run('rf_contact_build.js', {}, [st], undefined, { '$runIndex': '10' }))[0];
  ok(b0.rf_search && /site:linkedin\.com\/in "Sandstone Labs"/.test(b0.rf_search.q) && /United Arab Emirates/.test(b0.rf_search.q) && b0.rf_search.gl === 'ae' && !b10.rf_search && /cap \(10 a run\)/.test(b10.rf_skip),
    'role-first contact search: one Serper query for the Tier A role; none once 10 were made this run (contact_serper_cap)');
  const serp = { organic: [
    { title: 'Ali Raza - Former Head of RevOps - Sandstone Labs | LinkedIn', link: 'https://www.linkedin.com/in/ali-raza', snippet: 'Dubai, United Arab Emirates' },
    { title: 'Mona Hadi - Revenue Operations Manager - Sandstone Labs | LinkedIn', link: 'https://www.linkedin.com/in/mona-hadi', snippet: 'London, United Kingdom' },
    { title: 'Zaid Noor - Head of Revenue Operations - Sandstone Labs | LinkedIn', link: 'https://www.linkedin.com/in/zaid-noor', snippet: 'Dubai, United Arab Emirates · Revenue Operations' }] };
  const pk = (await run('rf_contact_pick.js', { 'RF Contact Search Build': [b0], 'Serper RF Contact Search': [serp] }, [serp]))[0];
  const a = pk.roles_out.find(r => r.tier === 'A'), bb = pk.roles_out.find(r => r.tier === 'B');
  ok(a.contact_name === 'Zaid Noor' && a.linkedin_handle === 'zaid-noor' && /picked by code/.test(a.contact_rung) && !bb.contact_name && pk.candidates_out.length === 1 && pk.stats.serper_searches === 1,
    'code picks the role-first contact: not a former employee, shown in the role\'s market; Tier B gets none');
  const serp2 = { organic: [{ title: '‏Samir Qadri “سمير قادري”‏ - Head of Revenue Operations - Sandstone Labs | LinkedIn', link: 'https://www.linkedin.com/in/samir-q', snippet: 'Dubai, United Arab Emirates' }] };
  const pk3 = (await run('rf_contact_pick.js', { 'RF Contact Search Build': [b0], 'Serper RF Contact Search': [serp2] }, [serp2]))[0];
  ok(pk3.roles_out.find(r => r.tier === 'A').contact_name === 'Samir Qadri' && pk3.roles_out.find(r => r.tier === 'A').first_name === 'Samir',
    'a LinkedIn name loses its direction marks and the second name in quotes (another script)');
  const pk2 = (await run('rf_contact_pick.js', { 'RF Contact Search Build': [b10] }, [b10]))[0];
  ok(/cap \(10 a run\) was used/.test(pk2.roles_out[0].contact_why) && pk2.stats.serper_searches === 0, 'over the cap: no search, the reason goes to Notes');
}
{ // Intake's role-first block and the wiring
  const I = read('intake.js'), Bd = read('../build.mjs');
  ok(/max_scored/.test(I) && /'not scored'/.test(I) && /srcPriority/.test(I) && /Not scored today/i.test(I), 'Intake ranks source roles, scores the top max_scored and holds the rest as "Not scored today"');
  ok(/link\('Intake', 'Role Details'\)/.test(Bd) && /link\('Role Details Done', 'Any Pending\?'\)/.test(Bd) && /link\('Role First\?', 'Role-first Posters', 0\)/.test(Bd) && /link\('Score & Gates', 'Role-first Contact\?'\)/.test(Bd),
    'wiring: details after Intake; posters before scoring; one capped search after it');
  ok(C.sources.role_first.max_scored === 18 && C.sources.role_first.contact_serper_cap === 10 && C.sources.linkedin.job_pages === 20, 'Config: 18 scored, 10 contact searches, 20 job pages');
  ok(C.sources.apify.budgets.linkedin_details === 0.7 && C.sources.apify.stop_usd === 4.5 && C.sources.apify.details.max_per_run === 10
    && Math.floor((C.sources.apify.budgets.linkedin_details / 30) / C.sources.apify.details.est_usd_per_job) === 5,
    'Apify details: $0.70 a month since score-v31 (about 5 roles a day; it used about $0.55 a month); the $4.50 stop still caps the month');
}

// ---- wiring ----
const B = read('../build.mjs');
ok(/link\('Board Check', 'Apify Usage'\)/.test(B) && /link\('Sources Done', 'Build Discovery Searches'\)/.test(B) && /\$\('Sources Done'\)/.test(read('intake.js')) && /\$\('Sources Done'\)/.test(read('sponsor_match.js')),
  'sources run after the board check and before discovery; Intake and the UK sponsor check read their roles');
ok(/'LinkedIn URL'/.test(read('expired_updates.js')) && /pipe_li/.test(read('build_run_output.js')) && /HYPERLINK\(\[@\[LinkedIn URL\]\]/.test(read('build_run_output.js')),
  'LinkedIn Job Link is one formula over LinkedIn URL (never a link of its own); existing rows get only their LinkedIn URL cell');
// ---- score-v31 (8b): LinkedIn company search for the "Google only" targets ----
{ const B = C.sources.apify.budgets;
  ok(B.company_search === 0.8 && B.linkedin_search === 2.5 && B.indeed === 1 && B.linkedin_details + B.company_search === 1.5,
    'company search: $0.80 a month from the details share; LinkedIn search ($2.50) and Indeed ($1.00) unchanged');
  const tc = [{ Company: 'Gulfstone Advisory Middle East', Market: 'UAE', 'Careers Platform': 'Google only', Status: 'Researched' },
    { Company: 'Harbour Lane Bank', Market: 'UK', 'Careers Platform': 'Google only', 'Careers Board': 'blocked 2026-11-18: browser, HTTP 403', Status: 'To research' },
    { Company: 'Willow Freight', Market: 'UAE', 'Careers Platform': 'Greenhouse', Status: 'Researched' },
    { Company: 'Parked Co', Market: 'UAE', 'Careers Platform': 'Google only', Status: 'Not a fit' }];
  const pc = (await run('sources_plan.js', { __state: {}, 'Apify Usage': [usage(0.2)], 'Apify Run List': [{ data: { items: [] } }], 'Read Target Companies': tc }))[0].plan;
  const cs = pc.apify.find(a => a.kind === 'li_company');
  ok(cs && cs.companies.includes('Gulfstone Advisory') && cs.companies.includes('Harbour Lane Bank') && !cs.companies.includes('Willow Freight') && cs.input.startUrls.length === 2
    && cs.input.startUrls.some(u => /%22Gulfstone%20Advisory%22/.test(u.url) && /United%20Arab%20Emirates/.test(u.url) && /f_TPR=r86400/.test(u.url)) && cs.input.maxJobs * 2 <= 60,
    'company search: one run over the Google only targets (names per market, "Middle East" cut, past 24 hours), at most 60 jobs; other systems and never-statuses left out');
  const pcs = (await run('sources_plan.js', { __state: { apify: { company_usd: { cycle: '2026-11-15', usd: 0.8 } } }, 'Apify Usage': [usage(0.2)], 'Apify Run List': [{ data: { items: [] } }], 'Read Target Companies': tc }))[0].plan;
  ok(!pcs.apify.some(a => a.kind === 'li_company') && pcs.notes.some(n => /company search: no run/.test(n)) && pcs.apify.some(a => a.kind === 'li'),
    'company search: no run once its $0.80 is spent this cycle, and LinkedIn search still runs (its share is not touched)');
  const pcl = (await run('sources_plan.js', { __state: { apify: { company_usd: { cycle: '2026-11-15', usd: 0.1 } } }, 'Apify Usage': [usage(0.2)],
    'Apify Run List': [{ data: { items: [{ actId: 'e98XAu5rphu6by5Kh', startedAt: '2026-11-15T08:00:00Z', usageTotalUsd: 0.25 }] } }], 'Read Target Companies': tc }))[0].plan;
  ok(pcl.apify.some(a => a.kind === 'li'), "company search spend on the shared actor is taken back out of LinkedIn search's share");
  const PC = { ...p1, apify: [{ kind: 'li_company', label: 'company', companies: ['Gulfstone Advisory', 'Harbour Lane Bank'] }], jsearch: [] };
  const spc = (await run('sources_postings.js', { 'Plan Sources': [{ plan: PC }], 'Read Alert Mail': [mailBody([]), mailBody([]), mailBody([]), mailBody([])],
    'Run Apify': [{ statusCode: 200, body: [{ id: '4100000201', title: 'Business Analyst', companyName: 'Gulfstone Advisory', location: 'Dubai, United Arab Emirates', postedAgo: '3 hours ago', descriptionText: 'Analysis. '.repeat(40) },
      { id: '4100000202', title: 'Business Analyst', companyName: 'Some Other Firm', location: 'Dubai, United Arab Emirates', postedAgo: '3 hours ago', descriptionText: 'Gulfstone Advisory client. '.repeat(20) }] }], JSearch: [] }, [{}]))[0];
  ok(spc.merged.some(m => m.company === 'Gulfstone Advisory') && !spc.merged.some(m => m.company === 'Some Other Firm'), 'company search: only roles at a searched target are kept (the keywords also match other text)');
}
// ---- score-v31 (8c): blocked Google only targets are searched again weekly ----
{ const I = read('intake.js');
  ok(C.blocked_recheck_days === 7 && C.recheck_after_days === 14 && /cutFor\(r\)/.test(I) && /blockedTarget/.test(I), 'Config: blocked targets every 7 days, others every 14');
  const bt = new Function('clean', 'cellOf', I.match(/const blockedTarget = [^\n]+/)[0] + '; return blockedTarget;')(v => String(v || '').trim(), (r, k) => r[k] || '');
  ok(bt({ 'Careers Platform': 'Google only', 'Careers Board': 'blocked 2026-11-18: browser, HTTP 403' }) && bt({ 'Careers Platform': 'Google only', 'Careers Board': 'site blocks the agent (bot check)' })
    && bt({ 'Careers Platform': 'Google only', 'Careers Board': 'iCIMS site asks for a sign-in' }) && !bt({ 'Careers Platform': 'Google only', 'Careers Board': 'browser run 2026-11-18: no job list on the page' })
    && !bt({ 'Careers Platform': 'Workday', 'Careers Board': 'blocked' }), 'a blocked site (blocked, bot check, 403, sign-in) counts; "no job list" and other systems do not');
}
console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
