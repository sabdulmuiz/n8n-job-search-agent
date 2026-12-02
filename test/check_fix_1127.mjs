// Checks the 27 Nov 2026 pm fix request outside n8n, on made-up and quoted postings: TALENTMATE and Connexus Recruit as
// agencies, a posting whose text names another employer, directional marks removed by fixText, the light run after a recent
// full run, and the open check giving picks the pages first with the real reason when one is left unchecked.
// Usage: node test/check_fix_1127.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: f => /HH/.test(f) ? (/T/.test(f) ? '20261127T0743' : '2026-11-27 07:43') : '2026-11-27', toMillis: () => Date.parse('2026-11-27T02:43:00Z') };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const FixedDate = class extends Date { static now() { return Date.parse('2026-11-27T02:43:00Z'); } };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), FixedDate)[0].json;
const helpers = read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js');
const mk = (light) => new Function('$', helpers + '\nreturn { agencyWhy, otherEmployer, fixText, lightReason, lightRun, xlDateTime };')(n => n === 'Config' ? one(C) : n === 'Control Done' ? one({ light }) : one({}));
const H = mk('');
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// item 1: agencies
ok(!!H.agencyWhy('TALENTMATE', 'Business & Data Analyst', '') && !!H.agencyWhy('Connexus Recruit', 'Junior Data Insights Analyst', ''), 'TALENTMATE and Connexus Recruit count as agencies');
const vere = 'Job Description Company Description Veremark is a remote-first HR tech scale-up on a mission to help the world trust faster. We are hiring a Business & Data Analyst to support the consolidation of acquired businesses into Veremark.';
ok(H.otherEmployer('TALENTMATE', vere) === 'Veremark', `text names another employer: "${H.otherEmployer('TALENTMATE', vere)}" (want Veremark)`);
ok(H.otherEmployer('Veremark', vere) === '' && H.otherEmployer('Veremark Ltd', vere) === '', 'the company itself is not another employer');
ok(H.otherEmployer('Acme', 'Acme is a fintech company. Our client is great. The company is a leader in payments.') === '', 'no other name: nothing');
ok(H.otherEmployer('Acme', 'Our partner Globex is a fast-growing fintech company.') === '', 'a name seen once only: nothing');
ok(H.otherEmployer('Acme Analytics', 'Acme is a data company. Join Acme.') === '', 'a shorter form of the company: nothing');
// item 2: directional marks
ok(H.fixText('‏Head of HR') === 'Head of HR' && H.fixText('a‪b‬⁦c⁩‎') === 'abc', 'directional marks removed (U+200E, U+200F, U+202A-U+202E, U+2066-U+2069)');
// item 5: light run
const xl = H.xlDateTime('2026-11-27 07:43');
const r = (id, at, secs) => ({ run_id: id, mode: 'live', date: H.xlDateTime(at), runtime_sec: secs });
ok(/full run 20261127T0400-link finished 3 h 18 min ago/.test(H.lightReason([r('20261127T0400-link', '2026-11-27 04:00', 1500)], xl, 6)), 'Run link run finished 04:25: the 07:43 run is light');
ok(H.lightReason([r('20261127T0100-link', '2026-11-27 01:00', 600)], xl, 6) === '', 'a run that finished more than 6 h earlier: full run');
ok(H.lightReason([r('20261127T0400-light', '2026-11-27 04:00', 300)], xl, 6) === '' && H.lightReason([{ ...r('x', '2026-11-27 04:00', 300), mode: 'paused' }], xl, 6) === '', 'a light or paused row does not count');
ok(H.lightReason([r('20261127T0400-link', '2026-11-27 04:00', 1500)], xl, 0) === '', 'light_after_hours 0: off');
ok(C.run_guard.light_after_hours === 6, 'Config: light_after_hours 6');
ok(mk('light run: x').lightRun() === 'light run: x' && H.lightRun() === '', 'lightRun reads the guard decision');
// the run guard sets it for the schedule only
{
  const code = read('run_guard.js').replace('//@helpers', helpers);
  const runs = [r('20261127T0400-link', '2026-11-27 04:00', 1500)];
  const guard = trig => new Function('$', '$execution', code)(n => n === 'Config' ? one({ ...C, trigger: trig, dry_run: false, link_token: 't', run_link: { token_sha256: '' } })
    : n === 'Read Runs' ? { first: () => ({ json: runs[0] }), all: () => runs.map(j => ({ json: j })) } : n === 'n8n API: Running Runs' ? one({ data: [] }) : one({}), { id: '900' })[0].json;
  const g = guard('schedule');
  ok(g.go && /light run/.test(g.light), 'run guard: the 07:43 schedule run goes ahead as a light run');
}
// light run: sources plan reads no mail and plans no paid source; discovery and Intake do nothing
{
  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  const code = read('sources_plan.js').replace('//@helpers', read('_helpers.js')).replace('//@sources', read('_sources.js'));
  const out = (await new AsyncFn('$', '$input', code)(n => n === 'Config' ? one(C) : n === 'Control Done' ? one({ light: 'light run: test' }) : one({}), { first: () => ({ json: {} }) }))[0].json;
  ok(out.plan.mail.length === 0 && out.plan.apify.length === 0 && out.plan.jsearch.length === 0 && out.plan.li.search_left === 0 && /light/.test(out.plan.light || ''), 'light run: no alert mail, Apify, JSearch or LinkedIn search planned');
  const d = new Function('$', read('discovery_build.js').replace('//@helpers', read('_helpers.js')))(n => n === 'Config' ? one(C) : n === 'Control Done' ? one({ light: 'light run: test' }) : one({}));
  ok(d.length === 1 && !d[0].json.q, 'light run: no discovery search');
}

// item 3: the open check gives picks every page first, and says why a pick is left unchecked
await (async () => {
  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  const C2 = { ...C, open_check: { ...C.open_check, pause_ms: 0, linkedin_gap_s: 0 } };
  const code = read('sources_linkedin.js').replace('//@helpers', read('_helpers.js')).replace('//@careers', read('_careers.js')).replace('//@sources', read('_sources.js'));
  const rows = [];
  for (let i = 1; i <= 26; i++) rows.push({ ID: i, Company: 'Co' + i, Role: 'Analyst', Status: 'Shortlisted', Tier: 'A', 'Fit Score': 90, Market: 'UAE', 'Next Action': `APPLY TODAY (${i}): Apply`, 'Job Link': `https://jobs.co${i}.example/1` });
  rows.push({ ID: 27, Company: 'LiOnly', Role: 'Analyst', Status: 'Shortlisted', Tier: 'A', 'Fit Score': 90, Market: 'UAE', 'Next Action': 'APPLY TODAY (9): Apply', 'Job Link': 'https://www.linkedin.com/jobs/view/123456/' });
  for (let i = 30; i < 40; i++) rows.push({ ID: i, Company: 'Old' + i, Role: 'Analyst', Status: 'Applied', 'Job Link': `https://jobs.old${i}.example/1` });
  const checked = Object.fromEntries(rows.slice(0, 20).map(x => [x.ID, '2026-11-27']));   // checked earlier today
  const plan = { li: { search_left: 0, job_left: 0, stopped: '2026-11-27: search page: blocked (HTTP 429)', last_ms: 0 }, state: { open_checked: checked } };
  const seen = [];
  const helpersObj = { httpRequest: async o => { seen.push(o.url); return { statusCode: 200, body: '<html><body>Apply now</body></html>', headers: {} }; } };
  const res = await new AsyncFn('$', '$input', code).call({ helpers: helpersObj },
    n => n === 'Config' ? one(C2) : n === 'Plan Sources' ? one({ plan }) : n === 'Read Pipeline' ? { first: () => ({ json: rows[0] }), all: () => rows.map(j => ({ json: j })) } : one({}),
    { first: () => ({ json: { merged: [] } }) });
  const oc = res[0].json.open_check;
  const picksChecked = rows.filter(x => x.ID <= 26).every(x => oc.checked.includes(String(x.ID)));
  ok(picksChecked, `open check: all 26 picks checked first, even those checked earlier today (${oc.checked.length} checked, pages ${JSON.stringify(oc.routes)})`);
  const lo = oc.not_checked.find(x => x.id === '27');
  ok(!!lo && /LinkedIn stopped earlier today/.test(lo.why) && /no company link/.test(lo.why), `a pick with only a LinkedIn link: "${lo && lo.why}"`);
  ok(!oc.not_checked.some(x => /^page budget used$/.test(x.why)), 'no bare "page budget used" reason');
})();

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
