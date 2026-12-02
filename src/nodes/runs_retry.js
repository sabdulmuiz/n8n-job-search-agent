// RUNS RETRY (code): after the wait, Runs read again. Rows still missing are sent once more.
//@helpers
const have = new Set(readRows('Read Runs Again').map(r => cellOf(r, 'run_id')));
const rows = $('Run Row').all().map(i => i.json).filter(r => !have.has(r.run_id));
return rows.map(r => ({ json: r }));
