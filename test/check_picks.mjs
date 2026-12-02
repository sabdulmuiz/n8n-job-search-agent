// Checks the daily picks (Batch E, apply-v1), outside n8n, on made-up rows: who can be picked, the order, at most 10
// marked rows, marks taken off, Pack lines for ranks 1-10, and the cell writes on rows already in Pipeline.
// Usage: node test/check_picks.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-18T07:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-18', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-18'; C.dry_run = false;
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
const H = new Function('$', read('_helpers.js') + '\nreturn { dailyPicks, pickMark, pickBase, pickRankOf, packPath, xlDate, openCheckQueue, closedWording, contactNoTitle };')(n => { if (n === 'Config') return one(C); throw new Error('node not run: ' + n); });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const T = H.xlDate('2026-11-18');
let n = 0;
const row = o => ({ id: ++n, company: 'Co' + n, role: 'Revenue Operations Analyst', track: 'GTM', market: 'UAE', tier: 'A', fit: 88, posted: T - 1, added: T - 1,
  status: 'Shortlisted', applied: '', next: 'Apply with a tailored CV', notes: '', sponsor: '', ...o });

// ---- who can be picked ----
{
  const rows = [row({ status: 'Applied' }), row({ applied: T }), row({ tier: 'B' }), row({ fit: 84 }), row({ posted: T - 8 }), row({ market: 'UK', sponsor: 'Check' }),
    row({ market: 'UK', sponsor: 'Yes' }), row({ posted: 0, added: T - 2 })];
  const r = H.dailyPicks(rows, T);
  ok(r.ranked.map(p => p.id).join() === '8,7,4', 'only Shortlisted, not applied, Tier A, fit 85+ (then 80-84 to fill), within 7 days; UK only with sponsor Yes; Date Added when no posted date (' + r.ranked.map(p => p.id) + ')');
}
// ---- 2 Dec 2026 (C3): the candidate list is target + 50% (23 for 15); fill from fit 80-84 only when short, after the 85+ rows ----
{
  n = 300;
  const rows = [row({ fit: 84, posted: T }), row({ fit: 79 }), ...Array.from({ length: 23 }, () => row({ fit: 86 }))];
  const r = H.dailyPicks(rows, T);
  ok(r.ranked.length === 23 && !r.ranked.some(p => p.fit < 85) && r.target === 15 && r.need === 23, '23 rows at 85+: 23 candidates, no 80-84 row (target 15, list 23)');
  const r2 = H.dailyPicks(rows.slice(0, 5), T);
  ok(r2.ranked.map(p => p.id).join() === '303,304,305,301' && r2.ranked[3].filled === true && r2.filled.length === 1, 'fewer: 80-84 rows fill after the 85+ ones, flagged; under 80 never (' + r2.ranked.map(p => p.id) + ')');
  const ch = new Map(r2.changes.map(c => [c.id, c]));
  ok(/Filled from 80-84 2026-11-18/.test(ch.get(301).notes) && ch.get(301).next === 'PICK (4): Apply with a tailored CV', 'a filled row gets "PICK (4)" and the Notes line "Filled from 80-84 <date>"');
}
// ---- order (C9: posted 0-2 days ago before 3-4 and 5-7 inside the fit band) ----
{
  n = 100;
  const rows = [row({ track: 'SALES', fit: 99 }), row({ track: 'STRAT', fit: 95 }), row({ track: 'BA', fit: 86 }), row({ track: 'GTM', fit: 91, market: 'Remote' }),
    row({ track: 'GTM', fit: 92, market: 'UAE', posted: T - 5 }), row({ track: 'GTM', fit: 90, market: 'UAE', posted: T })];
  const r = H.dailyPicks(rows, T);
  ok(r.ranked.map(p => p.id).join() === '106,104,105,103,102,101', 'SALES last; GTM/BA first; fit 90+ first; then fresh (0-2 days) before 5-7 days; then market priority (' + r.ranked.map(p => p.id) + ')');
  ok(r.ranked.find(p => p.id === 105).days_ago === 5 && r.ranked.find(p => p.id === 106).days_ago === 0, 'each candidate carries how many days ago it was posted');
}
// ---- the first target get PICK (n); APPLY TODAY kept while pickable; PICK marks come off; no Pack lines from the run ----
{
  n = 200;
  const rows = Array.from({ length: 30 }, (_, i) => row({ fit: 85 + (i % 10), posted: T - 1 }));
  rows[0].next = 'PICK (1): Apply with a tailored CV';             // yesterday's provisional pick, now outside the 23
  rows[1].next = 'APPLY TODAY (2): my own words';                    // the planner's final pick, still pickable: kept
  rows[2].next = 'APPLY TODAY (3): x'; rows[2].status = 'Expired';   // no longer pickable: the mark comes off
  const r = H.dailyPicks(rows, T);
  const ch = new Map(r.changes.map(c => [c.id, c]));
  ok(r.ranked.length === 23 && r.ranked.filter(p => p.provisional).length === 15, '23 candidates, the first 15 provisional');
  ok(!r.ranked.some(p => p.id === 201) ? ch.get(201).next === 'Apply with a tailored CV' : true, 'a PICK mark outside the list comes off');
  ok(!ch.has(202) || ch.get(202).next === 'APPLY TODAY (2): my own words', 'an APPLY TODAY mark on a pickable row is kept');
  ok(ch.get(203).next === 'x' && ch.get(203).drop_final, 'an APPLY TODAY mark on an Expired row comes off');
  ok(r.changes.every(c => !/Pack: /.test(c.notes)), 'the run writes no Pack line (packs follow the planner review)');
  ok(H.pickRankOf('APPLY TODAY (3): x') === 3 && H.pickBase('PICK (3): x') === 'x' && H.pickMark(2, '') === 'APPLY TODAY (2)' && H.pickMark(2, 'y', true) === 'PICK (2): y', 'mark helpers');
}
// ---- C9: at most 2 applications to one company in 30 days (dream targets exempt) ----
{
  n = 400;
  const rows = [row({ company: 'Same Co', status: 'Applied', applied: T - 3 }), row({ company: 'Same Co', fit: 95 }), row({ company: 'Same Co', fit: 94 }), row({ company: 'Same Co', fit: 93 }),
    row({ company: 'Dreamy', dream: true, status: 'Applied', applied: T - 2 }), row({ company: 'Dreamy', dream: true, status: 'Applied', applied: T - 1 }), row({ company: 'Dreamy', dream: true, fit: 92 })];
  const r = H.dailyPicks(rows, T);
  const ids = r.ranked.map(p => p.id);
  ok(ids.includes(402) && !ids.includes(403) && !ids.includes(404) && r.blocked.map(x => x.id).sort().join() === '403,404', 'one applied + one listed = 2: the other Same Co roles are blocked (' + ids + ')');
  ok(/Not a pick 2026-11-18: company limit \(2 in 30 days\)/.test(r.changes.find(c => c.id === 403).notes), 'a blocked role gets "Not a pick <date>: company limit (2 in 30 days)"');
  ok(ids.includes(407), 'a dream target is exempt');
}
// ---- Part B: a focused run picks from that market only and leaves other markets' marks ----
{
  n = 500;
  const rows = [row({ market: 'UK', sponsor: 'Yes' }), row({ market: 'UAE', next: 'APPLY TODAY (1): keep' }), row({ market: 'UAE' })];
  const HF = new Function('$', read('_helpers.js') + '\nreturn { dailyPicks };')(nm => { if (nm === 'Config') return one(C); if (nm === 'Control Done') return one({ market_focus: 'UK', apps_target: 3 }); throw new Error('no ' + nm); });
  const r = HF.dailyPicks(rows, T);
  ok(r.ranked.map(p => p.id).join() === '501' && r.target === 3 && r.need === 5 && !r.changes.some(c => c.id !== 501), 'UK focus: only the UK row; the UAE rows and their marks untouched; target 3 from the Dashboard');
}
// ---- score-v30: open check order and closed wording ----
{
  const R = o => ({ ID: o.id, Status: 'Shortlisted', Tier: 'A', 'Fit Score': 90, Market: 'UAE', 'Date Added': (T - 1 - 25569) * 864e5, 'Next Action': '', Notes: '', 'Job Link': 'https://jobs.example/' + o.id, ...o });
  const q = H.openCheckQueue([R({ id: 1, Status: 'Applied' }), R({ id: 2, Tier: 'B' }), R({ id: 3 }), R({ id: 4, 'Next Action': 'APPLY TODAY (2): x', 'LinkedIn URL': 'https://www.linkedin.com/jobs/view/4123456789/' }),
    R({ id: 5, Status: 'Withdrawn' }), R({ id: 6, Status: 'Applied', Notes: 'Posting closed 2026-11-10: x' }), R({ id: 7 })], { 3: '2026-11-17' }, T);
  ok(q.map(x => x.id).join() === '4,7,3,2,1', 'open check: picks first, then pick candidates (oldest check first), other Shortlisted, then Applied; closed rows and rows already noted skipped (' + q.map(x => x.id) + ')');
  ok(q[0].li && q[0].page === 'https://jobs.example/4' && !q.find(x => x.id === '1').li, 'LinkedIn link and company page found');
  ok(H.closedWording('<script>var m="This job has expired"</script><p>Apply now</p>') === '' && H.closedWording('<div>Sorry, this position has been filled.</div>') === 'position has been filled', 'closed wording counts only in visible text');
}
ok(H.contactNoTitle("Let's talk about AI in recruiting ⚡️") && !H.contactNoTitle('Head of Revenue Operations') && !H.contactNoTitle('Talent Acquisition Partner') && !H.contactNoTitle(''), 'a LinkedIn tagline is not a job title (Metaview, 19 Nov 2026)');
// ---- cell writes on rows already in Pipeline (Expired Updates) ----
{
  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  const s = read('expired_updates.js').replace('//@helpers', read('_helpers.js'));
  const head = ['ID', 'Status', 'Applied Date', 'Next Action', 'Notes'];
  const values = [head, [1, 'Shortlisted', '', 'PICK (4): Apply now', ''], [2, 'Shortlisted', '', 'Apply with a tailored CV', 'old note'],
    [3, 'Applied', 46000, 'APPLY TODAY (1): Apply', ''], [4, 'Shortlisted', '', 'I typed this', ''], [5, 'Shortlisted', '', 'APPLY TODAY (2): final', '']];
  const nodes = { Config: [C], 'Expired Rows': [{ expired: [], li_links: [], pick_updates: [{ id: 1, rank: 0 }, { id: 2, rank: 3, note_add: 'Filled from 80-84 2026-11-18' }, { id: 3, rank: 2 }, { id: 4, rank: 0 }, { id: 5, rank: 4 }] }] };
  const out = (await new AsyncFn('$', '$input', s)(nm => items(nodes[nm]), items([{ address: "'Pipeline'!A1:E6", values }]))).map(i => i.json);
  const at = a => (out.find(o => o.address === a) || {}).values;
  ok(String(at('D2')) === 'Apply now', 'a PICK row that drops out: mark removed');
  ok(String(at('D3')) === 'PICK (3): Apply with a tailored CV' && String(at('E3')) === 'old note\nFilled from 80-84 2026-11-18', 'a new candidate: PICK mark and the Notes line added');
  ok(String(at('D4')) === 'Apply', 'a row you applied to meanwhile: mark removed, not added');
  ok(!at('D5') && !at('E5'), 'a row without a mark that is not a pick is left alone');
  ok(!at('D6'), 'a row the planner made APPLY TODAY keeps its mark');
}
// ---- Picks File: job text kept for picks carried over from earlier runs (18 Nov 2026) ----
{
  const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
  const s = read('picks_file.js').replace('//@helpers', read('_helpers.js'));
  const CF = { ...C, sponsor_check: { ...(C.sponsor_check || {}), files_dir: '/tmp/agent-files' }, dry_run: false };
  const long = 'Full job text. '.repeat(80);
  const B = { write: true, picks_file: { date: '2026-11-18', picks: [] }, picks: [
    { rank: 1, id: 71, job_link: 'https://jobs.example/71', jd: long },
    { rank: 2, id: 50, job_link: 'https://jobs.example/50', jd: '' },                 // carried over: text in the store
    { rank: 3, id: 51, job_link: 'https://jobs.example/51', jd: 'Short card text' },  // carried over, cut: the store's longer text wins
    { rank: 6, id: 52, job_link: 'https://jobs.example/52', jd: '' }] };              // nothing anywhere: jd_short
  const store = { 'id:50': { jd: long, date: '2026-11-16' }, 'link:https://jobs.example/51': { jd: long, date: '2026-11-17' }, 'id:9': { jd: long, date: '2026-09-01' } };
  const run = st => new AsyncFn('$', '$input', s).call({ helpers: { getBinaryDataBuffer: async () => Buffer.from(JSON.stringify(st)) } },
    nm => { if (nm === 'Config') return one(CF); if (nm === 'Build Run Output') return one(B); throw new Error('node ' + nm); }, items([{}]).first ? { first: () => ({ json: {}, binary: st ? { data: {} } : undefined }) } : null);
  const out = await run(store);
  const file = JSON.parse(Buffer.from(out[0].binary.data.data, 'base64').toString('utf8')), kept = JSON.parse(Buffer.from(out[1].binary.data.data, 'base64').toString('utf8'));
  const by = id => file.picks.find(p => p.id === id);
  ok(by(71).jd === long && by(50).jd === long && by(51).jd === long, 'a carried-over pick gets its saved job text back (by ID, then link); a cut text is replaced by the longer saved one');
  ok(by(52).jd === '' && by(52).jd_short === true && by(71).jd_short === false, 'a pick with no text anywhere is marked jd_short (the pack task reads the job page)');
  ok(out[1].json.path === '/tmp/agent-files/pick_texts.json' && kept['id:71'] && kept['id:50'] && !kept['id:9'], 'pick_texts.json keeps today\'s picks and drops entries older than jd_keep_days');
  const out2 = await run(null);
  ok(out2.length === 2 && JSON.parse(Buffer.from(out2[0].binary.data.data, 'base64').toString('utf8')).picks.find(p => p.id === 52).jd_short, 'no store yet: the picks file is still written');
}
console.log(fails ? `FAILED: ${fails}` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
