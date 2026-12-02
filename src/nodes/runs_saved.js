// RUNS SAVED? (code): did Add to Runs work? Microsoft sometimes drops the connection (8 Nov 2026: no Runs row that
// day). On an error: wait, read Runs again, and add the row only if it is still missing (Runs Retry).
const out = $input.all().map(i => i.json || {});
const err = out.find(x => x.error);
if (!err) return [];
return [{ json: { why: String((err.error && (err.error.message || err.error)) || 'no reply').slice(0, 160) } }];
