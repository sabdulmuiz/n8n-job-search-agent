// REFRESH NOTES, step 4 (score-v33): the reply to tools/refresh_notes_server.mjs (JSON): each pick's verdict, what changed, and
// any cell write that failed (that pick then keeps its old Status in the verdict).
const M = $('Refresh Match').first().json || {};
let failed = [];
try { failed = $('Write Refresh Cells').all().map((it, i) => ({ it, c: (M.cells || [])[i] })).filter(x => x.it.json && x.it.json.error).map(x => (x.c || {}).address || '?'); } catch (e) { failed = []; }
// a Status write that failed: that pick keeps its old Status (and verdict) on the page
const picks = (M.picks || []).map(p => failed.includes(p.status_cell) && p.status !== p.old_status
  ? { ...p, status: p.old_status, when: /^(applied|outreach sent|replied|screening|interview|case|offer)/i.test(p.old_status || '') ? 'READY (Applied)' : 'WAIT (not applied yet)', note: 'Status write failed' } : p);
const out = { done: !!M.ok, date: M.date, write: M.write, mails_read: M.mails_read, confirmations: M.confirmations || [], changes: M.changes || [], picks, write_errors: failed };
if (!M.ok) return [{ json: { status: M.status || 500, page: M.page || JSON.stringify({ done: false, why: 'refresh failed' }) } }];
return [{ json: { status: 200, page: JSON.stringify(out) } }];
