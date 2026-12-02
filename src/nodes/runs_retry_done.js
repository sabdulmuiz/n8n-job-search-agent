// RUNS RETRY DONE (code): still not saved after the second try: the row goes to Holds (stage "runs"), where you
// see it, and the next run adds it to Runs (Build Run Output reads it back from the "Data:" part).
//@helpers
const out = $input.all().map(i => i.json || {});
const err = out.find(x => x.error);
if (!err) return [];
const why = String((err.error && (err.error.message || err.error)) || 'no reply').slice(0, 160);
const first = $('Runs Saved?').first().json.why;
return $('Runs Retry').all().map(i => i.json).map(r => ({ json: { 'Date': xlDate(CFG.today), 'Company': '(run)', 'Role': '', 'Stage': 'runs',
  'Reason': `Runs row for ${r.run_id} not saved after 2 tries (${first}; then ${why}). The next run adds it to Runs. Data: ${JSON.stringify(r)}`.slice(0, 2000),
  'Job Link': '', 'Domain': '', 'Run ID': CFG.run_id } }));
