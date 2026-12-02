// One Runs row, plus any Runs row an earlier run could not save (Build Run Output finds them in Holds).
const B = $('Build Run Output').first().json;
return B.write ? [B.run_row, ...(B.runs_backfill || [])].map(r => ({ json: r })) : [];
