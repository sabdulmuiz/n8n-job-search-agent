// Checks src/nodes/run_guard.js outside n8n (the Run and Pause shortcuts, the catch-up job, the daily schedule
// and the control table).
// Usage: node test/check_run_guard.mjs
import fs from 'node:fs';
import crypto from 'node:crypto';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const code = read('run_guard.js').replace('//@helpers\n', () => read('_helpers.js'));
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const TOKEN = 'test-token-0123456789abcdef';
const today = '2026-11-05', todaySerial = 46331;
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });

const CTL = (agent = 'On', until = '') => ({ address: 'Dashboard!G2:J3', values: [['Agent', 'Paused Until', 'Changed', 'Changed By'], [agent, until, todaySerial - 5, 'setup']] });
async function guard({ trigger, token = TOKEN, running = [], api = true, runs = [], me = '50', hash = crypto.createHash('sha256').update(TOKEN).digest('hex'), ctl = CTL(), until = '' }) {
  const nodes = {
    Config: [{ trigger, link_token: token, pause_until: until, dry_run: trigger === 'editor', today, run_link: { token_sha256: hash } }],
    'Read Control': [ctl],
    'n8n API: Running Runs': [api ? { data: running.map(id => ({ id: String(id), status: 'running' })) } : { error: { message: 'Unauthorized' } }],
    'Read Runs': runs
  };
  const $ = n => { if (!(n in nodes)) throw new Error('no node ' + n); return items(nodes[n]); };
  const out = await new AsyncFn('$', '$input', '$execution', code)($, items([{}]), { id: me });
  return out[0].json;
}
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const liveToday = { run_id: '20261105T0743-live', date: todaySerial, mode: 'live' };

let r = await guard({ trigger: 'editor', token: '', api: false, runs: [liveToday] });
ok(r.go && !r.via_link, 'editor (dry) run always goes ahead');
r = await guard({ trigger: 'schedule' });
ok(r.go, 'daily schedule: nothing ran today, nothing going: goes ahead');
r = await guard({ trigger: 'schedule', runs: [liveToday] });
ok(!r.go && r.guard === 'today', 'daily schedule: a live run already finished today: not started');
r = await guard({ trigger: 'catchup', runs: [{ ...liveToday, date: todaySerial + 0.3215 }] });
ok(!r.go && r.guard === 'today', 'catch-up: a live run today with its start time in the date (07:43) still counts as today');
r = await guard({ trigger: 'catchup', runs: [{ ...liveToday, date: todaySerial - 1 }] });
ok(r.go && r.via_link && r.status === 200 && /Started a live run/.test(r.page), 'catch-up: yesterday\'s run does not count; goes ahead and the page says so');
r = await guard({ trigger: 'catchup', runs: [liveToday] });
ok(!r.go && r.guard === 'today' && r.status === 409, 'catch-up: the daily run already happened today: not started (never twice)');
// 27 Nov 2026: the Runs table not read in time (Read Runs (Graph) timed out): the schedule and catch-up stop cleanly; the Run button goes ahead
r = await guard({ trigger: 'schedule', runs: [{ read_failed: true, why: 'timeout of 60000ms exceeded' }] });
ok(!r.go && r.guard === 'runsread', 'daily schedule: Runs not read in time: stops cleanly');
r = await guard({ trigger: 'catchup', runs: [{ read_failed: true, why: 'timeout' }] });
ok(!r.go && r.guard === 'runsread' && /could not be read in time/.test(r.page), 'catch-up: Runs not read in time: not started, the page says why');
r = await guard({ trigger: 'button', runs: [{ read_failed: true, why: 'timeout' }] });
ok(r.go, 'Run button: goes ahead even if Runs could not be read');
// 2 Dec 2026 (A1, A2): a stop leaves a Runs row (stopped_row) and the page says what really happens next
r = await guard({ trigger: 'schedule', runs: [{ read_failed: true, why: 'timeout' }] });
ok(r.stopped_row === true && /Press Run on the Dashboard; otherwise the next run is tomorrow at 07:43/.test(r.page) && !/tries again later/.test(r.page),
  'runsread: stopped_row set; the page says "Press Run ... tomorrow at 07:43" (no "tries again later")');
r = await guard({ trigger: 'catchup', runs: [liveToday] });
ok(!r.stopped_row, 'a run already done today is not a "stopped" row');
r = await guard({ trigger: 'catchup', api: false });
ok(r.guard === 'noapi' && r.stopped_row === true, 'catch-up with no n8n API: stopped_row set');
{ const rr = new Function('$input', fs.readFileSync(new URL('../src/nodes/read_runs.js', import.meta.url), 'utf8').replace('//@helpers', 'const clean = s => String(s || \'\').trim();'));
  const a = rr(items([{ values: [['run_id', 'date', 'mode'], ['x-live', 46331.3, 'live']] }])), b = rr(items([{ error: { message: 'timeout' } }]));
  ok(a.length === 1 && a[0].json.mode === 'live' && a[0].json.date === 46331.3 && b[0].json.read_failed === true, 'Read Runs: Graph values become rows; no reply = read_failed'); }
r = await guard({ trigger: 'catchup', runs: [{ ...liveToday, run_id: '20261105T0700-link' }] });
ok(r.go, 'catch-up: a run started by the link earlier today does not count as the daily run');
r = await guard({ trigger: 'catchup', running: [42] });
ok(!r.go && r.guard === 'running', 'catch-up: another run is going: not started');
r = await guard({ trigger: 'button', runs: [liveToday] });
ok(r.go && /Started a live run/.test(r.page), 'link: goes ahead even after today\'s daily run');
r = await guard({ trigger: 'button', running: [42] });
ok(!r.go && r.guard === 'running' && /already going/.test(r.page), 'link: another run is going: not started, the page says so');
r = await guard({ trigger: 'button', running: [50, 61] });
ok(r.go, 'link: only runs that started after this one are going: this one goes ahead (the later one stops)');
r = await guard({ trigger: 'button', token: 'wrong' });
ok(!r.go && r.status === 403 && /not recognised/.test(r.page), 'link: wrong token: refused (403)');
r = await guard({ trigger: 'button', hash: '' });
ok(!r.go && r.guard === 'token', 'link: no token set up in Config: refused');
r = await guard({ trigger: 'button', api: false });
ok(!r.go && r.guard === 'noapi', 'link: n8n API not reachable: refused');
r = await guard({ trigger: 'schedule', api: false });
ok(r.go, 'daily schedule: n8n API not reachable: still runs');
// --- the control table
const w = r => (r.control_write || {}).values ? r.control_write.values[0].join('|') : '';
r = await guard({ trigger: 'schedule', ctl: CTL('Paused', todaySerial + 3) });
ok(!r.go && r.guard === 'paused' && r.paused_row && !r.control_write && /paused until 2026-11-08/.test(r.message), 'daily schedule, Paused until a later date: not started, one Runs row "paused"');
r = await guard({ trigger: 'catchup', ctl: CTL('Paused', todaySerial + 3), runs: [{ run_id: '20261105T0743-paused', date: todaySerial, mode: 'paused' }] });
ok(!r.go && r.guard === 'paused' && !r.paused_row, 'catch-up while Paused: not started, and no second "paused" row today');
r = await guard({ trigger: 'schedule', ctl: CTL('Paused', '') });
ok(!r.go && /paused \(press Run/.test(r.message), 'Paused with no date: stays paused until Run');
r = await guard({ trigger: 'schedule', ctl: CTL('Paused', todaySerial) });
ok(r.go && w(r) === `On||${todaySerial}|auto-resume` && r.control_write.address === 'G3:J3' && r.control_write.sheet === 'Dashboard', 'Paused Until has come: set On, date cleared, Changed By auto-resume, then runs');
r = await guard({ trigger: 'catchup', ctl: CTL('Paused', todaySerial - 1), runs: [liveToday] });
ok(!r.go && r.guard === 'today' && w(r).startsWith('On||'), 'auto-resume still keeps the once-a-day rule');
r = await guard({ trigger: 'button', ctl: CTL('Paused', todaySerial + 9) });
ok(r.go && w(r) === `On||${todaySerial}|button`, 'Run while Paused: set On, date cleared, Changed By button, then runs');
r = await guard({ trigger: 'button' });
ok(r.go && !r.control_write, 'Run while On: runs, the control table is not written');
r = await guard({ trigger: 'pause', until: '2026-11-12' });
ok(!r.go && r.status === 200 && w(r) === `Paused|${todaySerial + 7}|${todaySerial}|button` && /^Paused until 2026-11-12/.test(r.message), 'Pause with a date: Paused + date, Changed By button, no run');
r = await guard({ trigger: 'pause', ctl: CTL('Paused', todaySerial + 2) });
ok(!r.go && w(r) === `Paused||${todaySerial}|button` && /runs again when you press Run/.test(r.message), 'Pause again with no date: the date is updated (cleared)');
r = await guard({ trigger: 'pause', until: '12/11/2026' });
ok(!r.go && r.status === 400 && !r.control_write, 'Pause with a date that is not YYYY-MM-DD: refused');
r = await guard({ trigger: 'pause', until: '2026-11-05' });
ok(!r.go && /already come/.test(r.message) && !r.control_write, 'Pause until today or earlier: refused');
r = await guard({ trigger: 'pause', token: 'wrong' });
ok(!r.go && r.status === 403 && !r.control_write, 'Pause with a wrong token: refused');
r = await guard({ trigger: 'schedule', ctl: { error: { message: 'Service unavailable' } } });
ok(r.go && /could not be read/.test(r.control_hold), 'control table unreadable: runs as On, with a Holds row');
r = await guard({ trigger: 'pause', ctl: { error: { message: 'Service unavailable' } } });
ok(!r.go && r.guard === 'ctlread', 'Pause with the control table unreadable: says it could not pause');
r = await guard({ trigger: 'editor', ctl: CTL('Paused', todaySerial + 3) });
ok(r.go && !r.control_write, 'dry runs ignore the control table');
r = await guard({ trigger: 'button', ctl: CTL('Paused', ''), running: [42] });
ok(!r.go && r.guard === 'running' && w(r).startsWith('On||'), 'Run while another run is going: set On, the new run does not start');
// The Runs row (10 Nov 2026): on a dropped connection it is tried again once (only if Runs still lacks it); if that
// fails too it goes to Holds, and the next run adds it from there. Serper discovery searches are always counted.
{
  const H2 = read('_helpers.js');
  const one = arr => items(arr);
  const node = (file, nodes, input = []) => new Function('$', '$input', read(file).replace('//@helpers', () => H2))(n => { if (!(n in nodes)) throw new Error('no node ' + n); return one(nodes[n]); }, one(input)).map(i => i.json);
  const CFG = { today: '2026-11-08', run_id: '20261108T0749-live', dry_run: false };
  ok(node('runs_saved.js', {}, [{ run_id: 'x' }]).length === 0, 'Runs row saved: nothing more to do');
  const saved = node('runs_saved.js', {}, [{ error: { message: 'The connection was aborted' } }]);
  ok(saved.length === 1 && /connection was aborted/.test(saved[0].why), 'Runs row not saved: wait and check again');
  const row = { run_id: '20261108T0749-live', mode: 'live', serper_searches: 9 };
  ok(node('runs_retry.js', { Config: [CFG], 'Read Runs Again': [{ run_id: '20261108T0749-live' }], 'Run Row': [row] }).length === 0, 'the row reached Runs after all: not sent again');
  ok(node('runs_retry.js', { Config: [CFG], 'Read Runs Again': [{ run_id: 'older' }], 'Run Row': [row] })[0].run_id === row.run_id, 'still missing: sent once more');
  const note = node('runs_retry_done.js', { Config: [CFG], 'Runs Saved?': [{ why: 'The connection was aborted' }], 'Runs Retry': [row] }, [{ error: 'Service unavailable' }]);
  ok(note.length === 1 && note[0].Stage === 'runs' && /^Runs row for 20261108T0749-live not saved after 2 tries .*The next run adds it to Runs\. Data: \{/.test(note[0].Reason) && JSON.parse(note[0].Reason.split('Data: ')[1]).serper_searches === 9,
    'second failure: a Holds row (stage "runs") with the row in it');
  // Build Run Output: the held row comes back, once; discovery searches counted even when discovery kept nothing
  const bro = (holds, runs, extra = {}) => node('build_run_output.js', { Config: [{ ...CFG, run_id: '20261109T0813-live', today: '2026-11-09', started_ms: Date.now(), write_enabled: true, prompt_version: 'v', pipeline_values: { markets: [], sources: [], cv_version: {}, next_action: {} }, targets: { first: [] }, llm: { score: [], draft: [], providers: {} }, caps: {} }],
    'Read Holds': holds, 'Read Runs': runs, 'Serper Discovery': [{}, {}, {}, {}, {}, {}, {}], ...extra })[0];
  const b1 = bro([{ Stage: 'runs', Reason: note[0].Reason }], [{ run_id: '20261107T1803-link' }]);
  ok(b1.runs_backfill.length === 1 && b1.runs_backfill[0].run_id === '20261108T0749-live', 'next run: the missing row is added to Runs with its own');
  ok(bro([{ Stage: 'runs', Reason: note[0].Reason }], [{ run_id: '20261108T0749-live' }]).runs_backfill.length === 0, 'already in Runs: not added twice');
  ok(b1.run_row.serper_searches === 7 && b1.run_row.discovery_searches === 7, 'Serper: 7 discovery searches counted when discovery kept nothing (run 99 said 0)');
  const out = new Function('$', read('out_run.js'))(n => one(n === 'Build Run Output' ? [{ ...b1, write: true }] : []));
  ok(out.length === 2, 'Run Row sends this run\'s row and the missing one');
}

// B6: a run started with the Run button researches up to run_now_company_cap (20); scheduled and catch-up runs stay at 12
{
  const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
  const now = { toFormat: () => '2026-11-14', toMillis: () => Date.now() };
  const cfg = trigger => new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live', trigger }), { mode: 'production' }, now, () => one({ mode: 'live' }), Date)[0].json;
  const caps = ['button', 'schedule', 'catchup'].map(t => cfg(t).caps.daily_company_cap);
  ok(caps.join(',') === '20,20,20', `company cap: Run button 20, schedule 20, catch-up 20 (2 Dec 2026) (${caps.join(',')})`);
}

// 2 Dec 2026 (B, C2): the six-column control box: Market Focus and Daily Applications Target are read, and a write keeps them
{
  const CTL6 = (agent, focus, tgt) => ({ address: 'Dashboard!G2:L3', values: [['Agent', 'Paused Until', 'Changed', 'Changed By', 'Market Focus', 'Daily Applications Target'], [agent, '', todaySerial - 5, 'setup', focus, tgt]] });
  let g = await guard({ trigger: 'schedule', ctl: CTL6('On', 'UK', 20) });
  ok(g.go && g.market_focus === 'UK' && g.apps_target === 20, `control box: Market Focus UK and target 20 read (${g.market_focus}, ${g.apps_target})`);
  g = await guard({ trigger: 'schedule', ctl: CTL6('On', 'All markets', '') });
  ok(g.go && g.market_focus === '' && !g.apps_target, 'control box: All markets and an empty target = no focus, default target');
  g = await guard({ trigger: 'schedule', ctl: CTL6('On', 'Narnia', 99) });
  ok(g.market_focus === '' && !g.apps_target && /Narnia/.test(String(g.market_focus_raw)), 'control box: an unknown market or a target outside 1-30 = All markets, default target');
  g = await guard({ trigger: 'button', ctl: CTL6('Paused', 'UAE', 12) });
  const v = ((g.control_write || {}).values || [[]])[0];
  ok(g.go && g.control_write.address === 'G3:L3' && v[4] === 'UAE' && v[5] === 12, 'Run while Paused: the write covers G3:L3 and keeps Market Focus and the target: ' + JSON.stringify(g.control_write));
}

// 2 Dec 2026 (Part G): the evening backlog run (kind=backlog) goes ahead after the morning run, never twice a day, stops when over or cleared
{
  const BL = { run_id: '20261105T2013-backlog', date: todaySerial + 0.84, mode: 'backlog' };
  const guardB = async (runs, until = '2026-11-09') => { const code2 = code; const nodes = { Config: [{ trigger: 'backlog', link_token: TOKEN, today, run_link: { token_sha256: crypto.createHash('sha256').update(TOKEN).digest('hex') }, backlog_run: { until, overdue_below: 20 } }],
    'Read Control': [CTL()], 'n8n API: Running Runs': [{ data: [] }], 'Read Runs': runs };
    const $ = n => { if (!(n in nodes)) throw new Error('no node ' + n); return items(nodes[n]); };
    return (await new AsyncFn('$', '$input', '$execution', code2)($, items([{}]), { id: '50' }))[0].json; };
  let g = await guardB([{ ...liveToday, backlog_never: 12, backlog_overdue: 40 }]);
  ok(g.go && g.via_link && !g.paused_row, 'backlog run: goes ahead after the morning live run (backlog not cleared)');
  g = await guardB([{ ...liveToday, backlog_never: 12, backlog_overdue: 40 }, BL]);
  ok(!g.go && g.guard === 'today', 'backlog run: never twice a day');
  g = await guardB([{ ...liveToday, backlog_never: 0, backlog_overdue: 19 }]);
  ok(!g.go && g.guard === 'backlog_off' && /backlog run is over/.test(g.page || g.message || ''), 'backlog run: stops once never researched is 0 and overdue under 20');
  g = await guardB([{ ...liveToday, backlog_never: 5, backlog_overdue: 40 }], '2026-11-04');
  ok(!g.go && g.guard === 'backlog_off', 'backlog run: stops after its end date');
  g = await guardB([{ ...liveToday, backlog_never: 5, backlog_overdue: 40 }].concat([]), '2026-11-09');
  const gp = await (async () => { const nodes = { Config: [{ trigger: 'backlog', link_token: TOKEN, today, run_link: { token_sha256: crypto.createHash('sha256').update(TOKEN).digest('hex') }, backlog_run: { until: '2026-11-09' } }],
    'Read Control': [CTL('Paused', todaySerial + 3)], 'n8n API: Running Runs': [{ data: [] }], 'Read Runs': [] };
    return (await new AsyncFn('$', '$input', '$execution', code)(n => items(nodes[n]), items([{}]), { id: '50' }))[0].json; })();
  ok(!gp.go && !gp.paused_row, 'backlog run: not while the agent is paused, and no paused Runs row');
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
