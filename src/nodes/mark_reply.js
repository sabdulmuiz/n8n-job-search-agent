// MARK SENT, step 3 (score-v33): the reply to tools/refresh_notes_server.mjs (JSON): a result per Pipeline ID, what changed, and any
// cell write that failed (that ID's result then says so).
const M = $('Mark Match').first().json || {};
if (!M.ok) return [{ json: { status: M.status || 500, page: M.page || JSON.stringify({ done: false, why: 'mark sent failed' }) } }];
let failed = [];
try { failed = $('Write Mark Cells').all().map((it, i) => ({ it, c: (M.cells || [])[i] })).filter(x => x.it.json && x.it.json.error).map(x => x.c || {}); } catch (e) { failed = []; }
const failedDate = failed.some(c => c.what === 'date sent');
const results = (M.results || []).map(r => failedDate && /^Date Sent/.test(r.result) ? { ...r, result: r.result + ' (write may have failed: check the tracker)' } : r);
return [{ json: { status: 200, page: JSON.stringify({ done: true, date: M.date, write: M.write, results, changes: M.changes || [], write_errors: failed.map(c => c.address || '?') }) } }];
