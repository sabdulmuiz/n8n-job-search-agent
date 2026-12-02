// Checks the daily board check outside n8n: B4 (only roles that could become a Pipeline row make a company "hot") and
// B7 (Pinpoint: a posting is new from the day a check first sees it; the first check of a board only records).
// Usage: node test/check_board_seen.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const FixedDate = class extends Date { static now() { return Date.parse('2026-11-14T08:00:00Z'); } };   // 27 Nov 2026: the run's start is the test's own day, not today
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, { toFormat: () => '2026-11-14', toMillis: () => Date.now() }, () => one({ mode: 'live' }), FixedDate)[0].json;
const code = read('board_check.js').replace('//@helpers', read('_helpers.js')).replace('//@careers', read('_careers.js'));
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;   // n8n runs a Code node as an async function
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
const post = (id, title, city = 'London') => ({ id, title, url: `https://kite.pinpointhq.com/en/postings/${id}`, path: `/en/postings/${id}`, location: { city, name: city }, workplace_type: 'onsite' });
const A = 'aaaaaaaa-1111-4111-8111-000000000001', B = 'bbbbbbbb-2222-4222-8222-000000000002';
const run = async (seen, data, pipeline = []) => {
  const nodes = { Config: [C], 'Build Board Checks': [{ ats: 'pinpoint', slug: 'kite', companies: ['Kite Co'], url: 'x', started: Date.now(), seen }],
    'Read Pipeline': pipeline, 'Read Holds': [], 'Read Target Companies': [] };
  return (await new AsyncFn('$', '$input', code)(n => items(nodes[n] || []), items([{ data: JSON.stringify({ data }) }])))[0].json;
};
// first check of the board: it only records
const r1 = await run({}, [post(A, 'Business Analyst')]);
ok(!r1.hot.length && r1.seen['pinpoint:kite'].ids[A].baseline === true && !Object.keys(r1.pinpoint_seen).length, 'Pinpoint, first check: postings recorded (no date), nothing is new');
// next check: A was there before; B is new today
const r2 = await run(r1.seen, [post(A, 'Business Analyst'), post(B, 'Data Analyst')]);
ok(r2.hot.length === 1 && r2.hot[0].roles.map(x => x.title).join() === 'Data Analyst' && r2.pinpoint_seen['pinpoint:kite:' + B] === '2026-11-14' && !r2.pinpoint_seen['pinpoint:kite:' + A],
  'Pinpoint, next check: only the posting not seen before is new, dated the day it was first seen');
// a board that did not answer keeps its record
const r3 = (await new AsyncFn('$', '$input', code)(n => items({ Config: [C], 'Build Board Checks': [{ ats: 'pinpoint', slug: 'kite', companies: ['Kite Co'], url: 'x', seen: r2.seen }] }[n] || []), items([{ error: { message: 'timeout' } }])))[0].json;
ok(r3.seen['pinpoint:kite'] && r3.seen['pinpoint:kite'].ids[B], 'a board that did not answer keeps what was seen before');
// B4: a company at its active-role limit is left alone; language, senior and US time-zone titles are not usable
const C3 = 'cccccccc-3333-4333-8333-000000000003', D = 'dddddddd-4444-4444-8444-000000000004', E = 'eeeeeeee-5555-4555-8555-000000000005';
const r4 = await run(r1.seen, [post(A, 'Business Analyst'), post(C3, 'Account Executive (German Speaker)'), post(D, 'Senior Data Analyst'), post(E, 'AMER Data Analyst')]);
ok(!r4.hot.length && /Kite Co \(language, senior, US time zone titles only\)/.test(r4.skipped.join()), 'B4: only language, senior and AMER titles are new: not hot, and the summary says why');
const r5 = await run(r1.seen, [post(A, 'Business Analyst'), post(B, 'Data Analyst')], [{ ID: 12, Company: 'Kite Co', Status: 'Applied' }]);
ok(!r5.hot.length && /Kite Co \(active role, Pipeline ID 12\)/.test(r5.skipped.join()), 'B4: a company with an active role (Applied, ID 12) is left alone');
// score-v16: a company the run will skip (a Withdrawn Pipeline row, recently) is left alone, with the reason
{ const r7 = await run(r1.seen, [post(A, 'Business Analyst'), post(B, 'Data Analyst')], [{ ID: 21, Company: 'Kite Co', Status: 'Withdrawn' }]);
  ok(!r7.hot.length && /Kite Co \(not researched now: Withdrawn, Pipeline ID 21\)/.test(r7.skipped.join()), 'a company the run skips (Withdrawn, ID 21) is not counted as having a new role'); }
// B4 (14 Nov): "enterprise" counts against a title only when it is not a junior one (SDR, BDR, Sales Development)
{ const F = 'ffffffff-6666-4666-8666-000000000006', G = '99999999-7777-4777-8777-000000000007';
  const r6 = await run(r1.seen, [post(A, 'Business Analyst'), post(F, 'Enterprise Sales Development Representative'), post(G, 'Enterprise Account Executive')]);
  ok(!r6.hot.length, 'score-v16: an SDR title (Enterprise Sales Development Representative) is not a new role, nor is Enterprise Account Executive');
  const r8 = await run(r1.seen, [post(A, 'Business Analyst'), post(F, 'Business Development Associate'), post(G, 'Business Development Manager')]);
  ok(r8.hot.length === 1 && r8.hot[0].roles.map(x => x.title).join() === 'Business Development Manager', 'score-v16: Business Development Associate counts as SDR/BDR; Business Development Manager does not'); }
// score-v20: a careers site with no posting dates (list or job page) follows the same rule: the first check records a baseline,
// a later check dates a new posting by the day it first saw it (pinpoint_seen, read by Parse Jobs), and IDs seen earlier are kept
{ const rss = ids => '<rss><channel>' + ids.map(([id, t]) => `<item><title>${t}</title><link>https://careers.kite.example/jobs/${id}-x</link><tt:locations><tt:location><tt:city>Dubai</tt:city><tt:country>United Arab Emirates</tt:country></tt:location></tt:locations><description>x</description></item>`).join('') + '</channel></rss>';
  const site = { ats: 'teamtailor', slug: 'careers.kite.example', companies: ['Kite Co'], site: { platform: 'teamtailor', board: 'careers.kite.example' } };
  const runSite = async (seen, ids) => {
    const nodes = { Config: [{ ...C, careers_sites: { ...C.careers_sites, pause_ms: 0 } }], 'Build Board Checks': [{ url: '', started: Date.now(), seen, careers_sites: [site] }], 'Read Pipeline': [], 'Read Holds': [], 'Read Target Companies': [] };
    const http = async () => ({ statusCode: 200, body: rss(ids) });
    return (await new AsyncFn('$', '$input', code).call({ helpers: { httpRequest: http } }, n => items(nodes[n] || []), items([{}])))[0].json; };
  const s1 = await runSite({}, [[101, 'Data Analyst']]);
  ok(s1.careers_read === 1 && !s1.hot.length && s1.seen['teamtailor:careers.kite.example'].ids['101'].baseline === true && !Object.keys(s1.pinpoint_seen).length, 'undated careers site, first check: postings recorded as a baseline, nothing is new');
  const s2 = await runSite(s1.seen, [[102, 'Business Analyst']]);
  ok(s2.hot.length === 1 && s2.hot[0].roles[0].title === 'Business Analyst' && s2.pinpoint_seen['teamtailor:careers.kite.example:102'] === '2026-11-14' && !s2.pinpoint_seen['teamtailor:careers.kite.example:101']
    && s2.seen['teamtailor:careers.kite.example'].ids['101'], 'undated careers site, next check: the new posting is dated the day first seen; the baseline one is kept (never new), even when the list no longer shows it');
  const fp = read('filter_postings.js');
  ok(/Date = first seen by agent \(\$\{d\}\)\./.test(fp) && /firstSeenNote\(p\)/.test(fp) && /first seen by the daily board check \(\$\{f\}\)/.test(read('parse_jobs.js')), 'a role dated this way gets "Date = first seen by agent (<date>)" in Notes (Pinpoint and careers sites)'); }
ok(/'pinpoint'/.test(read('config.js').match(/boards: \[[^\]]*\]/)[0]) && /boards_seen\.json/.test(read('board_seen_file.js')) && /CFG\.dry_run/.test(read('board_seen_file.js')), 'Pinpoint is in the daily check; the seen file is saved on live runs only');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
