// Checks the careers-site readers (score-v20, Batch B) against saved real pages of each platform (test/fixtures/careers:
// real structure and markup, made-up company names, hosts and job texts). No network: every request is answered from the
// saved pages, so a reader that asks for a different URL fails here.
// Usage: node test/check_careers.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const fixture = f => JSON.parse(fs.readFileSync(new URL('./fixtures/careers/' + f + '.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-11-15T12:00:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-15', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-15';
C.careers_sites.max_pages = 1; C.careers_sites.pause_ms = 0;   // the pages were saved with one page per country
const H = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\nreturn { readCareers, careersGet, careersPlatform, careersSiteOf, titleTrack, marketInfo, CAREERS_READERS };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const tracks = Object.keys(C.tracks);

// a request is answered from the saved pages (same method and URL), anything else is a 404
const server = recs => { const asked = []; const raw = async o => {
  asked.push(o.url);
  const r = recs.find(x => x.method === (o.method || 'GET') && x.url === o.url && (!o.body || x.body === JSON.stringify(o.body)));
  if (!r) return { statusCode: 404, body: 'not saved' };
  let body = r.response; try { body = JSON.parse(r.response); } catch (e) {}
  return { statusCode: 200, body };
}; raw.asked = asked; return raw; };
// the job page read is the one whose page was saved
const run = async (file, site) => { const recs = fixture(file), raw = server(recs); const get = H.careersGet(raw);
  const saved = p => recs.slice(1).some(x => [p.page_url, p.path, '/' + p.id, 'Id=%22' + p.id, 'job=' + p.id + '&', '-' + p.id + '/'].filter(Boolean).some(k => x.url.includes(k)));
  const res = await H.readCareers(site, get, { want: saved, max_details: 1 }); res.asked = raw.asked; return res; };
const shape = p => p.id && p.title && /^https:\/\//.test(p.url) && typeof p.location === 'string' && 'posted_ms' in p && p.date_source && typeof p.date_trusted === 'boolean';
const day = ms => ms == null ? '-' : new Date(ms).toISOString().slice(0, 10);

const cases = [
  ['workday', { platform: 'workday', board: 'harbour.wd5/Harbour_Careers' }, r => {
    const d = r.postings.find(p => p.detail_read);
    return r.postings.length >= 5 && r.postings.every(p => /^Posted|workday/.test(p.date_source) || p.date_source === 'none')
      && r.postings.some(p => /United Kingdom|United Arab Emirates|Saudi Arabia|Ireland|Netherlands/.test(p.location))
      && d && d.date_source === 'workday.startDate' && d.description.length > 100 && /harbour\.wd5\.myworkdayjobs\.com\/Harbour_Careers\/job\//.test(d.url); }],
  ['oracle', { platform: 'oracle', board: 'abcd.fa.em2.oraclecloud.com|CX_1001' }, r => r.postings.length >= 6 && r.postings.every(p => p.date_source.startsWith('oracle.') && p.posted_ms)
      && r.postings.every(p => p.url.endsWith('/sites/CX_1001/job/' + p.id)) && r.postings.some(p => p.detail_read && p.description.length > 100)],
  ['successfactors_rmk', { platform: 'successfactors', board: 'careers.dunemotors.example' }, r => r.postings.length >= 5 && r.postings.every(p => /\/job\/.+\/\d+\/$/.test(p.url) && p.url.includes(p.id))
      && r.postings.some(p => p.date_source === 'successfactors.jobDate')],
  ['successfactors_tiles', { platform: 'successfactors', board: 'careers.quilladvisory.example' }, r => r.postings.length >= 3 && r.postings.every(p => p.link_words && /\/job\//.test(p.url))
      && r.postings[0].link_market === 'Saudi Arabia'],   // links naming one of your markets come first
  ['successfactors_classic', { platform: 'successfactors', board: 'career2.successfactors.eu|larkmutual' }, r => r.postings.length >= 5 && r.postings.every(p => p.date_source === 'successfactors.Posted-Date' && p.description.length > 50)
      && r.postings.every(p => p.url.includes('career_job_req_id=' + p.id))],
  ['phenom', { platform: 'phenom', board: 'careers.oasisretail.example' }, r => r.postings.length >= 5 && r.postings.some(p => p.detail_read && p.description.length > 100) && r.postings.every(p => p.date_source === 'phenom.postedDate' || /schema\.org/.test(p.date_source))
      && r.postings.every(p => /^https:\/\/careers\.oasisretail\.example\/global\/en\/job\//.test(p.url))],
  ['eightfold', { platform: 'eightfold', board: 'kite.eightfold.ai|kiteconsulting.example' }, r => r.postings.length >= 3 && r.postings.every(p => /eightfold\.t_create/.test(p.date_source))
      && r.postings.every(p => /United Arab Emirates|Saudi Arabia|United Kingdom|Qatar|Netherlands/.test(p.location) && p.url.endsWith('/' + p.id))],
  ['icims', { platform: 'icims', board: 'careers-heronpartners.icims.com' }, r => r.postings.length >= 5 && r.postings.every(p => /\/jobs\/\d+\//.test(p.url) && !/in_iframe/.test(p.url))
      && r.postings.some(p => p.detail_read && /schema\.org/.test(p.date_source) && p.description.length > 100) && r.postings.some(p => /, [A-Z]{2}$/.test(p.location))],
  ['teamtailor', { platform: 'teamtailor', board: 'careers.fennecwealth.example' }, r => r.postings.length === 3 && r.postings.every(p => p.date_source === 'teamtailor.pubDate' && p.description.length > 50)
      && r.postings.some(p => p.remote && /United Arab Emirates/.test(p.location))],
  ['avature', { platform: 'avature', board: 'jobs.ibexadvisory.example/careersME' }, r => r.postings.length >= 5 && r.postings.every(p => p.date_source === 'avature.pubDate' || /schema\.org/.test(p.date_source))
      && r.postings.every(p => /\/careersME\/(?:Job|Pipeline)Detail\//.test(p.url))],
  ['amazon', { platform: 'amazon', board: 'amazon.jobs' }, r => r.postings.length >= 5 && r.postings.every(p => p.date_source === 'amazon.posted_date' && p.description.length > 100 && /^https:\/\/www\.amazon\.jobs\/en\/jobs\//.test(p.url))],
  ['recruitee', { platform: 'recruitee', board: 'jobs.sandpiper.example' }, r => r.postings.length === 3 && r.postings.every(p => p.date_source === 'recruitee.published_at' && p.posted_ms && p.description.length > 100 && /^https:\/\/jobs\.sandpiper\.example\/o\//.test(p.url))
      && r.postings.some(p => p.remote && /Dubai, United Arab Emirates; Remote/.test(p.location))],
  // score-v29 (Batch F): eight more systems
  ['bamboohr', { platform: 'bamboohr', board: 'quillfarm' }, r => { const d = r.postings.find(p => p.detail_read);
    return r.postings.length === 3 && d && d.id === '41' && d.date_source === 'bamboohr.datePosted' && day(d.posted_ms) === '2026-11-12' && /Dubai/.test(d.location) && d.description.length > 100
      && r.postings.some(p => p.remote && /Remote/.test(p.location)) && r.postings.filter(p => !p.detail_read).every(p => p.date_source === 'none'); }],
  ['breezy', { platform: 'breezy', board: 'tidewell' }, r => r.postings.length === 2 && r.postings.every(p => p.date_source === 'breezy.published_date' && p.posted_ms)
      && r.postings.some(p => p.detail_read && /London/.test(p.location) && p.description.length > 100) && r.postings.some(p => p.remote)],
  ['zoho', { platform: 'zoho', board: 'saltbay.zohorecruit.com' }, r => r.postings.length === 2 && r.postings.some(p => p.detail_read && /Riyadh, Saudi Arabia/.test(p.location) && /revenue reporting/.test(p.description) && !/None/.test(p.location))
      && r.postings.every(p => p.date_source === 'none')],
  ['personio', { platform: 'personio', board: 'larchworks' }, r => r.postings.length === 2 && r.postings.every(p => p.date_source === 'personio.createdAt' && p.posted_ms)
      && r.postings.some(p => p.title === 'Strategy Associate' && p.location === 'Amsterdam' && p.description.length > 100 && p.has_detail)],
  ['jazzhr', { platform: 'jazzhr', board: 'ferncastle' }, r => r.postings.length === 2 && r.postings.some(p => p.detail_read && p.id === 'Ab3dEf6hIj' && /schema\.org/.test(p.date_source) && day(p.posted_ms) === '2026-11-11' && p.description.length > 100 && /Dublin/.test(p.location))],
  ['jobvite', { platform: 'jobvite', board: 'marlowsys' }, r => r.postings.length === 2 && r.postings.some(p => p.detail_read && /London, United Kingdom/.test(p.location) && p.description.length > 100)
      && r.postings.every(p => /^https:\/\/jobs\.jobvite\.com\/marlowsys\/job\//.test(p.url))],
  ['taleo', { platform: 'taleo', board: 'careers.oakmere.example|ext' }, r => r.postings.length === 2 && r.postings.every(p => p.date_source === 'taleo.posted (list)')
      && r.postings.some(p => p.detail_read && day(p.posted_ms) === '2026-11-13' && /United Arab Emirates, Dubai/.test(p.location) && /revenue reporting/.test(p.description) && !/!\*!/.test(p.description))],
  ['talentera', { platform: 'talentera', board: 'careers.reedvale.example' }, r => r.postings.length === 2 && r.postings.some(p => p.detail_read && p.title === 'Business Analyst' && /schema\.org/.test(p.date_source) && p.description.length > 100)],
  ['radancy', { platform: 'radancy', board: 'careers.wrenaudit.example' }, r => r.postings.length >= 1 && r.postings.some(p => p.detail_read && p.title && /schema\.org/.test(p.date_source) && p.description.length > 100)]
];
for (const [file, site, check] of cases) {
  const r = await run(file, site);
  const missed = r.asked.filter(u => !fixture(file).some(x => x.url === u));
  ok(r.status === 'ok' && r.postings.every(p => shape(p) || (p.link_words && !p.detail_read)) && check(r) && !missed.length,
    `${file}: ${r.note}${missed.length ? ' (asked for unsaved ' + missed[0].slice(0, 90) + ')' : ''}; e.g. ${(r.postings.find(p => p.detail_read) || r.postings[0] || {}).title || '-'} (${day((r.postings.find(p => p.detail_read) || r.postings[0] || {}).posted_ms)})`);
}

// a bot check or a block: the site is left alone, nothing retried or worked around
{ const get = H.careersGet(async () => ({ statusCode: 403, body: '<html><title>Just a moment...</title></html>' }));
  const r = await H.readCareers({ platform: 'workday', board: 'harbour.wd5/Harbour_Careers' }, get, {});
  ok(r.status === 'blocked' && !r.postings.length && get.stats.requests === 1, `a bot check stops the site after one request (${r.note})`);
  const get2 = H.careersGet(async () => ({ statusCode: 200, body: '<html><head><title>Attention Required! | Cloudflare</title></head></html>' }));
  ok((await H.readCareers({ platform: 'icims', board: 'x.icims.com' }, get2, {})).status === 'blocked', 'a challenge page with HTTP 200 counts as blocked too');
  const get4 = H.careersGet(async () => ({ statusCode: 200, body: '<html><head><title>Sign In | Heron Partners</title></head><body><form><input type="password"></form></body></html>' }));
  const r4 = await H.readCareers({ platform: 'icims', board: 'careers-heronpartners.icims.com' }, get4, {});
  ok(r4.status === 'blocked' && /asks to sign in/.test(r4.note), `a site that sends the agent to a sign-in page is blocked, never signed in to (${r4.note})`);
  const get3 = H.careersGet(async () => ({ statusCode: 500, body: 'oops' }));
  ok((await H.readCareers({ platform: 'teamtailor', board: 'x.teamtailor.com' }, get3, {})).status === 'failed', 'a server error is a failure, not a block');
}
// pacing: two requests to the same site wait pause_ms between them
{ C.careers_sites.pause_ms = 300; const times = []; const get = H.careersGet(async () => { times.push(Date.now()); return { statusCode: 200, body: '{}' }; });
  await get('https://a.example/1'); await get('https://a.example/2'); await get('https://b.example/1');
  ok(times[1] - times[0] >= 290 && times[2] - times[1] < 150, `requests to one site are paced (${times[1] - times[0]} ms); another site does not wait`); C.careers_sites.pause_ms = 0; }
// the proxy setting (tests only) sends every request to <proxy>/<host>/<path>
{ C.careers_sites.proxy = 'http://127.0.0.1:8787/cs'; let seen = ''; const get = H.careersGet(async o => { seen = o.url; return { statusCode: 200, body: '{}' }; });
  await get('https://harbour.wd5.myworkdayjobs.com/wday/cxs/x'); C.careers_sites.proxy = '';
  ok(seen === 'http://127.0.0.1:8787/cs/harbour.wd5.myworkdayjobs.com/wday/cxs/x', 'the test proxy keeps host and path'); }

// detector: the platform and board from a link or a saved page
const det = (u, h) => { const d = H.careersPlatform(u, h || ''); return d ? `${d.platform}|${d.board}` : ''; };
ok(det('https://harbour.wd5.myworkdayjobs.com/en-US/Harbour_Careers/job/x') === 'workday|harbour.wd5/Harbour_Careers', 'detector: a Workday link');
ok(det('https://abcd.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/jobs') === 'oracle|abcd.fa.em2.oraclecloud.com|CX_1001', 'detector: an Oracle link');
ok(det('https://career2.successfactors.eu/career?company=larkmutual&site=x') === 'successfactors|career2.successfactors.eu|larkmutual', 'detector: a SuccessFactors classic link');
ok(det('https://careers-heronpartners.icims.com/jobs') === 'icims|careers-heronpartners.icims.com' && det('https://cookie-policy-scripts.icims.com/x.js') === '', 'detector: an iCIMS link; iCIMS script hosts are not boards');
// score-v29: the browser reader takes today's browser run (Browser Jobs) and never fetches anything itself
{ const BJ = { browser: { written_at: new Date(NOW).toISOString(), sites: [
    { board: 'www.kestrelpartners.example/careers/search', status: 'ok', note: '2 job links', postings: [
      { id: 'www.kestrelpartners.example/careers/job/77', title: 'Strategy Analyst', url: 'https://www.kestrelpartners.example/careers/job/77', location: 'Dubai', posted_ms: null, description: '' },
      { id: 'j78', title: 'Business Analyst', url: 'https://www.kestrelpartners.example/careers/job/78', location: 'London', posted_ms: Date.parse('2026-11-12'), date_source: 'browser: schema.org datePosted', description: 'x'.repeat(400) } ] },
    { board: 'careers.ospreyre.example/jobs', status: 'blocked', note: 'CAPTCHA or bot check', postings: [] } ] } };
  const HB = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\nreturn { readCareers, careersGet, careersSiteOf };')(n => one(n === 'Config' ? C : n === 'Browser Jobs' ? BJ : {}));
  let asked = 0; const get = HB.careersGet(async () => { asked++; return { statusCode: 200, body: '' }; });
  const site = HB.careersSiteOf('Browser', 'www.kestrelpartners.example/careers/search', '');
  const r = await HB.readCareers(site, get, { want: () => true });
  ok(site.platform === 'browser' && r.status === 'ok' && r.postings.length === 2 && !asked && r.postings[0].date_source === 'none' && r.postings[1].date_trusted && r.postings[1].has_detail,
    `browser: postings from today's browser run, no requests (${r.note})`);
  const rb = await HB.readCareers({ platform: 'browser', board: 'careers.ospreyre.example/jobs' }, get, {});
  ok(rb.status === 'blocked' && /CAPTCHA/.test(rb.note), `browser: a site the browser run found blocked is blocked here too (${rb.note})`);
  const rm = await HB.readCareers({ platform: 'browser', board: 'www.other.example/jobs' }, get, {});
  const H0 = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\nreturn { readCareers };')(n => one(n === 'Config' ? C : n === 'Browser Jobs' ? { why: 'no browser_jobs.json' } : {}));
  const r0 = await H0.readCareers({ platform: 'browser', board: 'www.kestrelpartners.example/careers/search' }, get, {});
  ok(rm.status === 'failed' && r0.status === 'failed' && /no browser_jobs/.test(r0.note), `browser: a site missing from the run, or no run today, is a failure, not a block (${r0.note})`);
}
ok(det('https://saltbay.zohorecruit.com/jobs/Careers', '') === 'zoho|saltbay.zohorecruit.com' && det('https://ferncastle.applytojob.com/apply/Ab3dEf6hIj/x', '') === 'jazzhr|ferncastle'
  && det('https://careers.oakmere.example/careersection/ext/jobdetail.ftl?job=1', '') === 'taleo|careers.oakmere.example|ext' && det('https://quillfarm.bamboohr.com/careers/41', '') === 'bamboohr|quillfarm'
  && det('https://jobs.jobvite.com/marlowsys/job/oAb12Cd3', '') === 'jobvite|marlowsys' && det('https://larchworks.jobs.personio.de/job/900101', '') === 'personio|larchworks', 'detector: Zoho, JazzHR, Taleo on its own host, BambooHR, Jobvite and Personio from a job link');
ok(H.careersSiteOf('Zoho Recruit', 'saltbay.zohorecruit.com', '') && H.careersSiteOf('Zoho Recruit', 'saltbay.zohorecruit.com', '').platform === 'zoho' && H.careersSiteOf('JazzHR', 'ferncastle', '').platform === 'jazzhr', 'the column labels Zoho Recruit and JazzHR map to their readers');
ok(det('https://careers.fennecwealth.example/jobs', '<script src="https://scripts.teamtailor-cdn.com/x.js"></script> teamtailor') === 'teamtailor|careers.fennecwealth.example', 'detector: a Teamtailor site on its own host');
ok(det('https://www.amazon.jobs/en/') === 'amazon|amazon.jobs' && det('https://boards.greenhouse.io/kestrel') === 'greenhouse|kestrel', 'detector: amazon.jobs and a Greenhouse board by their links');
const page = (f, i) => fixture(f)[i].response;
ok(det('https://careers.oasisretail.example/', page('phenom', 0)).startsWith('phenom|'), 'detector: a saved Phenom page');
ok(det('https://careers.dunemotors.example/search/', '<link href="//rmkcdn.successfactors.com/x.css">' + page('successfactors_rmk', 0)).startsWith('successfactors|careers.dunemotors.example'), 'detector: a SuccessFactors career site page');
ok(det('https://careers.wrenaudit.example/job/x/1', page('radancy', 1)) === 'own site (JobPosting)|careers.wrenaudit.example', 'detector: a job page with schema.org JobPosting data');
ok(det('https://careers.example/careers', '<a href="https://jobs.example/x">Our jobs</a>') === 'own site|careers.example', 'detector: no system found is "own site"');
ok(det('https://jobs.sandpiper.example/', '<script>{"analyticsHost":"careers-analytics.recruitee.com"}</script>') === 'recruitee|jobs.sandpiper.example' && det('https://sandpiper.recruitee.com/') === 'recruitee|sandpiper', 'detector: Recruitee on its own host (its analytics host is not the board) and on recruitee.com');
ok(H.careersSiteOf('SAP SuccessFactors', 'careers.dunemotors.example', '').platform === 'successfactors' && H.careersSiteOf('Oracle Recruiting Cloud', 'abcd.fa.em2.oraclecloud.com|CX_1001', '').platform === 'oracle', 'the column accepts "SAP SuccessFactors" and "Oracle Recruiting Cloud"');
// shared group sites: "<board> for <Company>" keeps only postings whose title names the company (and searches for it);
// a board with a path is a listing page read page by page, never the whole site's sitemap
{ const sx = H.careersSiteOf('Workday', 'pelican.wd1/PGC for Kite Consulting', '');
  ok(sx.platform === 'workday' && sx.board === 'pelican.wd1/PGC' && sx.only === 'Kite Consulting', 'Careers Board "<board> for <Company>": the board and the company filter');
  const bodies = [];
  const gw = H.careersGet(async o => { bodies.push(o.body); return { statusCode: 200, body: { total: 2, facets: [], jobPostings: [
    { title: 'Kite Consulting - Business Analyst', externalPath: '/job/Dubai/BA_R_1', locationsText: 'Dubai', postedOn: 'Posted 2 Days Ago', bulletFields: ['R_1'] },
    { title: 'Pelican Insurance - Data Analyst', externalPath: '/job/Dubai/DA_R_2', locationsText: 'Dubai', postedOn: 'Posted 1 Day Ago', bulletFields: ['R_2'] }] } }; });
  const rw = await H.readCareers(sx, gw, {});
  ok(rw.postings.map(p => p.title).join('|') === 'Kite Consulting - Business Analyst' && bodies[0].searchText === 'Kite Consulting' && /Kite Consulting only/.test(rw.note), `a group Workday site: searched for the company, other companies' postings dropped (${rw.note})`);
  const urls = [];
  const pages = { 1: '<a href="/job/analyst-in-dubai-uae-jid-1001">a</a><a href="/job/coordinator-in-dubai-uae-jid-1002">b</a>', 2: '<a href="/job/manager-in-riyadh-saudi-arabia-jid-1003">c</a><a href="/job/analyst-in-dubai-uae-jid-1001">a</a>', 3: '' };
  const gl = H.careersGet(async o => { urls.push(o.url); const pg = (o.url.match(/page=(\d+)/) || [])[1]; return { statusCode: 200, body: pages[pg] ?? '' }; });
  const rl = await H.readCareers(H.careersSiteOf('Own site (JobPosting)', 'careers.swiftgroup.example/jobs?options=7', ''), gl, {});
  ok(rl.postings.length === 3 && urls.length === 3 && urls.every(u => /careers\.swiftgroup\.example\/jobs\?options=7&page=\d$/.test(u)) && !urls.some(u => /sitemap/.test(u)),
    `a listing-page board: pages read until one adds nothing new; no sitemap (${urls.length} requests)`); }
// the Target Companies columns decide; "Google only" turns a site off
ok(H.careersSiteOf('Workday', 'harbour.wd5/Harbour_Careers', '').platform === 'workday' && H.careersSiteOf('Google only', 'blocked 15 Nov', 'https://harbour.wd5.myworkdayjobs.com/Harbour_Careers').platform === 'google only'
  && H.careersSiteOf('', '', 'https://harbour.wd5.myworkdayjobs.com/Harbour_Careers').board === 'harbour.wd5/Harbour_Careers' && H.careersSiteOf('', '', 'https://boards.greenhouse.io/kestrel') === null,
  'Careers Platform / Careers Board columns first, then a link to a system; "Google only" switches the reader off; board platforms keep their own readers');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
