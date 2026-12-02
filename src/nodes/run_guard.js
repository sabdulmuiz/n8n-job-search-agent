// RUN GUARD (code): decides whether this run goes ahead, and what changes in the control table.
//  - Editor runs (dry runs) always go ahead and ignore the control table.
//  - The Run and Pause shortcuts and the catch-up job must carry the private token (Config run_link).
//  - Control table (Dashboard, ControlTbl: Agent On / Paused, Paused Until):
//      daily schedule or catch-up: Paused stops the run (one Runs row a day, mode "paused"); once Paused Until
//        has come (the run on that date goes ahead), it is set back to On ("auto-resume") and the run goes ahead;
//      Run (kind=button): sets On (if Paused) and runs;  Pause (kind=pause): sets Paused (+ date), no run.
//      If the table cannot be read, the run goes ahead as On and a Holds row says so.
//  - No live run starts while another run of this workflow is going (n8n API: running executions; the
//    earlier one wins). If the API cannot be asked, the daily schedule still runs; the shortcuts and catch-up do not.
//  - The daily schedule and the catch-up job run once a day: not if a live run already finished today
//    (Runs tab; runs started by the Run shortcut, Run ID "...-link", do not count).
// A run that does not go ahead writes nothing else. The shortcut gets a short page saying what happened.
//@helpers
const trig = CFG.trigger || 'schedule';
const viaLink = trig === 'button' || trig === 'catchup' || trig === 'pause' || trig === 'backlog';
const today = xlDate(CFG.today);
const isoOf = serial => new Date(XL_EPOCH + serial * 86400000).toISOString().slice(0, 10);
const PAGES = {
  started: 'Started a live run. Results appear in your workbook in about 20 minutes. You can close this tab.',
  running: 'Not started: a run is already going. Results appear in your workbook when it finishes.',
  today: 'Not started: the daily run already happened today.',
  token: 'Not started: this link is not recognised.',
  noapi: 'Not started: the agent cannot check for a run in progress (the n8n API key is not set up).',
  paused: 'Not started: the agent is paused{until}.',
  pause_set: 'Paused{until}.',
  pause_date: 'Not paused: the date is not recognised (use YYYY-MM-DD).',
  pause_past: 'Not paused: that date has already come. Pick a later date.',
  ctlread: 'Not paused: the control table on the Dashboard could not be read.',
  backlog_off: 'Not started: the evening backlog run is over (its 7 days ended or the backlog is cleared).',
  runsread: 'Not started: the Runs table could not be read in time (the Mac may have been asleep). Press Run on the Dashboard; otherwise the next run is tomorrow at 07:43.'
};
let untilText = '';
const page = key => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Job search agent</title></head>` +
  `<body style="font-family:-apple-system,Segoe UI,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5"><p>${PAGES[key].replace('{until}', untilText)}</p></body></html>`;
let control_write = null, control_hold = '', paused_row = false, light = '', stopped_row = false, market_focus = '', market_focus_raw = '', apps_target = 0;
const out = (go, key, why, status) => [{ json: { go, guard: key, why, trigger: trig, via_link: viaLink,
  status: status || (go ? 200 : key === 'token' ? 403 : key === 'pause_date' ? 400 : 409), page: page(key), message: PAGES[key].replace('{until}', untilText),
  control: ctl, control_write, control_hold, paused_row, light, stopped_row, market_focus, market_focus_raw, apps_target } }];
let ctl = null;
// 2 Dec 2026 (B1, C2): Market focus and Daily applications target come from the control table (read below); the Run link's
// &market= gives one run its own focus (B4) without changing the Dashboard. An editor (dry) run uses the table's values too.
const readCtlExtras = () => {
  const raw = (() => { try { return $('Read Control').first().json || {}; } catch (e) { return {}; } })();
  if (!Array.isArray(raw.values) || raw.values.length < 2) return;
  const [hdr, row] = raw.values, at = k => { const i = hdr.findIndex(x => lc(x).trim() === lc(k)); return i < 0 ? undefined : row[i]; };
  market_focus_raw = clean(at('Market Focus') ?? '');
  market_focus = focusOf(market_focus_raw);
  apps_target = targetOf(at('Daily Applications Target'));
};
readCtlExtras();
if (clean(CFG.market_param || '')) { market_focus_raw = clean(CFG.market_param); market_focus = focusOf(market_focus_raw); }
if (trig === 'editor' || CFG.dry_run) return out(true, 'started', 'editor run');

// sha256: in the helpers (score-v33)
if (viaLink) {
  const want = lc((CFG.run_link || {}).token_sha256 || '');
  if (!want || !CFG.link_token || sha256(CFG.link_token) !== want) return out(false, 'token', 'link token missing or wrong');
}

// control table: the Graph reply for the table's range (header row, then the one row)
const raw = (() => { try { return $('Read Control').first().json || {}; } catch (e) { return {}; } })();
if (Array.isArray(raw.values) && raw.values.length >= 2 && raw.address) {
  const [hdr, row] = raw.values;
  const at = k => row[hdr.findIndex(x => lc(x).trim() === lc(k))];
  const m = String(raw.address).match(/^(.*)!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?\d+$/);
  if (m && hdr.some(x => lc(x).trim() === 'agent')) {
    const r = Number(m[3]) + 1;
    const ms = toMs(at('Paused Until'));
    ctl = { row, agent: clean(at('Agent')), paused: lc(at('Agent')).trim() === 'paused', until: Number.isFinite(ms) ? Math.round((ms - XL_EPOCH) / 86400000) : null,
      sheet: m[1].replace(/^'|'$/g, '').replace(/''/g, "'"), row_address: `${m[2]}${r}:${m[4]}${r}`, headers: hdr };
  }
}
// 2 Dec 2026: the other columns of the row (Market Focus, Daily Applications Target) keep the values they had
const setCtl = (agent, until, by) => { control_write = ctl ? { sheet: ctl.sheet, address: ctl.row_address,
  values: [ctl.headers.map((h, i) => ({ agent, 'paused until': until, changed: today, 'changed by': by })[lc(h).trim()] ?? (ctl.row[i] ?? ''))] } : null; };
if (trig === 'pause') {
  const u = CFG.pause_until;
  if (u && !/^\d{4}-\d{2}-\d{2}$/.test(u)) return out(false, 'pause_date', 'pause date not recognised: ' + u.slice(0, 40));
  if (u && xlDate(u) <= today) return out(false, 'pause_past', 'pause date already come: ' + u);
  if (!ctl) return out(false, 'ctlread', 'control table not readable', 502);
  untilText = u ? ' until ' + u + '. The agent runs again that morning' : '. The agent runs again when you press Run';
  setCtl('Paused', u ? xlDate(u) : '', 'button');
  return out(false, 'pause_set', 'paused ' + (u || 'until Run'), 200);
}
if (!ctl) control_hold = 'The control table (Dashboard, ControlTbl) could not be read, so this run went ahead as if the agent were On.';
else if (ctl.paused) {
  if (trig === 'button') setCtl('On', '', 'button');
  else if (ctl.until != null && ctl.until <= today) setCtl('On', '', 'auto-resume');
  else {
    untilText = ctl.until != null ? ' until ' + isoOf(ctl.until) : ' (press Run to start it again)';
    paused_row = trig !== 'backlog' && !readRows('Read Runs').some(r => lc(cellOf(r, 'mode', 'Mode')) === 'paused' && Math.floor(Number(cellOf(r, 'date', 'Date'))) === today);
    return out(false, 'paused', 'agent paused');
  }
}

// another run of this workflow going? (the earlier one goes ahead)
const api = (() => { try { return $('n8n API: Running Runs').first().json || {}; } catch (e) { return {}; } })();
const me = Number($execution.id);
if (!Array.isArray(api.data)) {
  if (viaLink) { stopped_row = trig === 'catchup'; return out(false, 'noapi', 'n8n API not reachable: ' + String((api.error && (api.error.message || api.error)) || 'no reply').slice(0, 120)); }
} else if (api.data.some(e => String(e.id) !== String($execution.id) && (!Number.isFinite(me) || Number(e.id) < me))) {
  return out(false, 'running', 'another run is going');
}

// 2 Dec 2026 (Part G): the evening backlog run, through the Run link (kind=backlog): not past its end date, and not once the
// backlog is cleared (the latest Runs row with the counts: backlog_never 0 and backlog_overdue under overdue_below)
if (trig === 'backlog') {
  const BR = CFG.backlog_run || {};
  if (!BR.until || CFG.today > BR.until) return out(false, 'backlog_off', 'backlog run past its end date ' + (BR.until || '(none set)'));
  const rr = (() => { try { return $('Read Runs').first().json || {}; } catch (e) { return {}; } })();
  if (!rr.read_failed) {
    if (readRows('Read Runs').some(r => lc(cellOf(r, 'mode', 'Mode')) === 'backlog' && Math.floor(Number(cellOf(r, 'date', 'Date'))) === xlDate(CFG.today)))
      return out(false, 'today', 'a backlog run already happened today');
    const last = readRows('Read Runs').filter(r => clean(cellOf(r, 'backlog_never')) !== '').slice(-1)[0];
    if (last && Number(cellOf(last, 'backlog_never')) === 0 && Number(cellOf(last, 'backlog_overdue')) < Number(BR.overdue_below || 20))
      return out(false, 'backlog_off', 'backlog cleared: never researched 0, overdue ' + cellOf(last, 'backlog_overdue'));
  }
  return out(true, 'started', 'backlog run');
}
// once a day for the schedule and the catch-up job
if (trig !== 'button') {
  // 27 Nov 2026: the Runs table could not be read in time (a sleeping Mac, a Graph error): stop cleanly (A2, 2 Dec: the page says to press Run)
  const rr = (() => { try { return $('Read Runs').first().json || {}; } catch (e) { return {}; } })();
  // 2 Dec 2026 (A1): a stop of the daily schedule or the catch-up leaves a Runs row (mode "stopped") and a local log line
  if (rr.read_failed) { stopped_row = true; return out(false, 'runsread', 'Runs table not read in time: ' + clean(rr.why || '')); }
  const today = xlDate(CFG.today);
  const ranToday = readRows('Read Runs').some(r => lc(cellOf(r, 'mode', 'Mode')) === 'live' && Math.floor(Number(cellOf(r, 'date', 'Date'))) === today
    && !/-link$/.test(String(cellOf(r, 'run_id', 'Run ID'))));
  if (ranToday) return out(false, 'today', 'a live run already finished today');
  // 27 Nov 2026 pm: a full live run (the Run link's included) that finished less than light_after_hours ago: this run is light
  light = lightReason(readRows('Read Runs'), xlDateTime(CFG.started), Number((CFG.run_guard || {}).light_after_hours || 0), market_focus);
}
return out(true, 'started', trig + ' run');
