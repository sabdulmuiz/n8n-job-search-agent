// CONTROL DONE (code): the run guard's decision after the control table was written (if it needed writing).
// A pause that could not be written says so on the shortcut's page; a failed "set On" goes to Holds and the run
// goes ahead. When the agent is paused, the daily schedule writes one Runs row a day with mode "paused".
//@helpers
const g = { ...$('Run Guard').first().json };
if (g.control_write) {
  const r = (() => { try { return $('Write Control').first().json || {}; } catch (e) { return { error: 'not run' }; } })();
  const failed = !!r.error || !Array.isArray(r.values);
  if (failed) {
    const why = String((r.error && (r.error.message || r.error)) || 'no reply').slice(0, 160);
    if (g.trigger === 'pause') {
      g.status = 502; g.guard = 'ctlwrite'; g.message = 'Not paused: the workbook could not be updated (' + why + ').';
      g.page = g.page.replace(/<p>[\s\S]*<\/p>/, '<p>' + g.message.replace(/</g, '&lt;') + '</p>');
    } else g.control_hold = [g.control_hold, `Could not set Agent to On in the control table (${why}); this run went ahead. Set it to On yourself.`].filter(Boolean).join(' ');
  }
  g.control_written = !failed;
}
// 2 Dec 2026 (A1): a stopped run (Runs not read in time, n8n API not reachable for the catch-up) writes its own row, mode "stopped", with the reason in note
g.paused_run_row = g.stopped_row ? { run_id: CFG.run_id.replace(/-(live|link)$/, '') + '-stopped', date: CFG.started ? xlDateTime(CFG.started) : xlDate(CFG.today), mode: 'stopped',
  note: (g.guard + ': ' + g.why).slice(0, 250), model: '', prompt_version: CFG.prompt_version } : g.paused_row ? { run_id: CFG.run_id.replace(/-(live|link)$/, '') + '-paused', date: CFG.started ? xlDateTime(CFG.started) : xlDate(CFG.today), mode: 'paused',
  model: '', prompt_version: CFG.prompt_version } : null;
return [{ json: g }];
