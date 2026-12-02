// The agent is paused: one Runs row for today (mode "paused"), written once a day.
const g = $('Control Done').first().json;
return g.paused_run_row ? [{ json: g.paused_run_row }] : [];
