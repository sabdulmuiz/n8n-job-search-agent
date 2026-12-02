// Checks score-v25 (Groq's daily token budget), outside n8n, on made-up runs and postings: this run's tokens from the reply
// checks, today's earlier runs from the Runs table, scoring stopped past stop_scoring_at (roles wait as "Not scored today:
// model limit"), and the "(model limit)" Holds row (a late Run Now, roles left unscored). Usage: node test/check_budget.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-17', toMillis: () => Date.parse('2026-11-17T09:00:00Z') };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
C.today = '2026-11-17'; C.started_ms = Date.parse('2026-11-17T09:00:00Z');   // 14:00 PKT
const XL = d => Math.round((Date.parse(d + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 864e5);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
// a $ with Read Runs rows and the reply checks' runs (each run: its items' llm_hist, the last entry = that call)
const dollar = (runs, checks = {}) => n => {
  if (n === 'Config') return one(C);
  if (n === 'Read Runs') return { all: () => runs.map(j => ({ json: j })), first: () => ({ json: runs[0] || {} }) };
  if (checks[n]) return { all: (b, i) => { if (i == null) i = checks[n].length - 1; if (i >= checks[n].length) throw new Error('no run ' + i); return [{ json: { llm_hist: checks[n][i] } }]; },
    first: () => ({ json: {} }), last: () => ({ json: { llm_hist: checks[n][checks[n].length - 1] } }) };
  throw new Error('node not run: ' + n);
};
const H = $ => new Function('$', read('_helpers.js') + '\nreturn { groqRunTokens, groqDayBefore, groqBudget, groqLimitHold, groqFallbackRunTokens, groqMain };')($);

// ---- 1. tokens: today's earlier runs and this run ----
const runsToday = [{ run_id: 'a', date: XL('2026-11-17') + 0.32, groq_tokens: 60000 }, { run_id: 'b', date: XL('2026-11-17') + 0.5, groq_tokens: 50000 },
  { run_id: 'y', date: XL('2026-11-16') + 0.32, groq_tokens: 90000 }];
const checks = { 'Check Score Reply': [[{ slot: 'groq', t: 1, tok: 5000 }], [{ slot: 'groq', t: 1, tok: 5000 }, { slot: 'groq', t: 2, tok: 6000 }], [{ slot: 'gemini', t: 3, tok: 9000 }]],
  'Check Draft Reply': [[{ slot: 'groq', t: 10, tok: 1200 }], [{ slot: 'groq', t: 11, tok: 1300 }]] };
const h = H(dollar(runsToday, checks));
ok(h.groqDayBefore() === 110000, 'today\'s earlier runs: 60,000 + 50,000 (yesterday\'s 90,000 not counted)');
ok(h.groqRunTokens() === 13500, 'this run: every Groq reply counted once (5,000 + 6,000 scoring, 1,200 + 1,300 drafts), Gemini not counted');
const b = h.groqBudget();
ok(b.day === 123500 && !b.over && b.stop === 170000, 'budget: 123,500 today, under the 170,000 stop');

// ---- 2. Filter Postings past the stop: the company is not scored, its roles wait ----
const filt = read('filter_postings.js').replace('//@helpers', () => read('_helpers.js'));
const post = id => ({ job_id: id, title: 'Business Analyst', description: 'SQL, Excel and dashboards for the finance team. '.repeat(8), url: 'https://jobs.example/b' + id,
  location: 'Dubai, United Arab Emirates', posted_date: '2026-11-16', posted_ms: Date.parse('2026-11-16T09:00:00Z'), date_trusted: true, date_source: 'greenhouse.first_published', age_days: 1 });
const state = { company: 'Mirage Ledger', domain: 'mirageledger.example', market: 'UAE', tracks: ['BA'], linkedin_name: 'Mirage Ledger', startup: false, holds: [], stats: {}, postings: [post('1'), post('2')] };
const runF = runs => new Function('$input', '$', filt)(one(state), dollar(runs, {}))[0].json;
const under = runF(runsToday), over = runF([{ run_id: 'a', date: XL('2026-11-17') + 0.32, groq_tokens: 171000 }]);
ok(under.has_roles && under.postings.length >= 1 && !under.model_limited, 'under the stop: roles go on to scoring');
ok(!over.has_roles && over.model_limited && over.holds.filter(x => x.stage === 'scoring' && /^Not scored today: model limit \(Groq tokens today 171,000; scoring stops at 170,000, drafts still run\)\. Retried next run\./.test(x.reason)).length >= 1 && !over.postings.length,
  'past the stop: the company is not scored and its role waits in Holds ("Not scored today: model limit ...", stage scoring)');
const fin = new Function('$input', read('finish_company.js'))(one({ ...over, stats: {} }))[0].json.company_result;
ok(fin.scoring_failed && fin.model_limited, 'the company stays due (not marked Researched): it is tried again next run');

// ---- 3. Intake: a role held at the model limit is not "already handled" ----
const I = read('intake.js');
ok(/parse failed\|model limit/.test(I) && /model limit\/i\.test\(cellOf\(r, 'Reason'\)\)\) continue;/.test(I), 'Intake: a model-limit hold keeps its first-found date (retry) and does not count as handled');

// ---- 4. the "(model limit)" Holds row ----
const h2 = H(dollar(runsToday, {}));
const late = h2.groqLimitHold({ before: 110000, run: 4000, day: 114000 }, 0, 'button');
const cut = h2.groqLimitHold({ before: 60000, run: 115000, day: 175000 }, 3, 'schedule');
const none = h2.groqLimitHold({ before: 60000, run: 40000, day: 100000 }, 0, 'schedule');
const early = h2.groqLimitHold({ before: 40000, run: 40000, day: 80000 }, 0, 'button');
ok(late && late.company === '(model limit)' && /^Run Now started with 110,000 Groq tokens already used today \(over 50% of about 200,000\)\./.test(late.reason),
  'a Run Now started past half the allowance gets a "(model limit)" Holds row saying so');
ok(cut && /3 roles not scored \(model limit\): they come back next run/.test(cut.reason) && /today 175,000/.test(cut.reason), 'a run that left roles unscored says how many');
ok(none === null && early === null, 'no row for a normal run, or a Run Now under half the allowance');

// ---- 5. the Runs row ----
const B = read('build_run_output.js');
ok(/groq_tokens: GBo\.run, groq_tokens_day: GBo\.day, groq_limited: limitedRoles/.test(B), 'Runs: groq_tokens (this run), groq_tokens_day (today so far) and groq_limited');
const S = JSON.parse(fs.readFileSync(new URL('../sample-data/workbook_schema.json', import.meta.url)));
ok(['groq_tokens', 'groq_tokens_day', 'groq_limited'].every(c => S.runs.columns.includes(c)), 'the schema has the three Runs columns');

// ---- 6. per model, UTC day (17 Nov 2026: Groq's limits are per model; its day starts 00:00 UTC = 05:00 PKT) ----
{
  const rows = [{ run_id: 'early', date: XL('2026-11-17') + 3 / 24, groq_tokens: 40000 }, { run_id: 'm', date: XL('2026-11-17') + 0.32, groq_tokens: 60000, groq_fallback_tokens: 7000 },
    { run_id: 'y', date: XL('2026-11-16') + 0.32, groq_tokens: 90000 }];
  ok(H(dollar(rows)).groqDayBefore() === 60000, 'Groq day = UTC day: a 03:00 PKT run belongs to the day before (05:00 PKT reset); a 07:40 PKT run counts');
  const C0 = C.started_ms; C.started_ms = Date.parse('2026-11-16T23:00:00Z');   // 04:00 PKT on 17 Nov: still Groq's 16 Nov
  ok(H(dollar(rows.filter(r => r.run_id !== 'm'))).groqDayBefore() === 90000 + 40000, 'at 04:00 PKT the 16 Nov 07:40 run and the 03:00 run still count (Groq has not reset yet)');
  C.started_ms = C0;
  const mixed = { 'Check Score Reply': [[{ slot: 'groq', model: 'openai/gpt-oss-120b', t: 1, tok: 5000 }], [{ slot: 'groq', model: 'openai/gpt-oss-120b', t: 1, tok: 5000 }, { slot: 'groq', model: 'openai/gpt-oss-20b', t: 2, tok: 3000 }]],
    'Check Draft Reply': [[{ slot: 'gemini', model: 'gemini-3.8-flash', t: 9, tok: 800 }]] };
  const hm = H(dollar(rows, mixed));
  ok(hm.groqMain() === 'openai/gpt-oss-120b' && hm.groqRunTokens() === 5000 && hm.groqFallbackRunTokens() === 3000, 'each model has its own tally: the main model 5,000, another Groq model 3,000 (shown apart), Gemini none');
  ok(hm.groqBudget().day === 65000 && hm.groqDayBefore('openai/gpt-oss-20b') === 7000, 'the 170,000 stop reads the main model\'s UTC-day total; the fallback reads its own column');
  ok(/groq_fallback_tokens: groqFallbackRunTokens\(\)/.test(B) && S.runs.columns.includes('groq_fallback_tokens') && /model: \(s\.llm_request/.test(read('llm_check.js')), 'Runs: groq_fallback_tokens; each reply records its model');
}
console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
