// MARK SENT, step 2 (score-v33): Date Sent for the Outreach rows of the Pipeline IDs Muiz sent notes for (only when empty; a typed
// date is kept), a Notes line, then the Outreach sync for those Pipeline rows only (Applied -> Outreach Sent; Outreach Date).
// Unknown IDs are listed and change nothing. Written only when inbox.write is on (else a preview).
//@helpers
//@inbox
const S = $('Mark Start').first().json || {};
const tbl = n => { try { return ibTable($(n).first().json); } catch (e) { return ibTable(null); } };
const pipe = tbl('Mark Pipeline'), outr = tbl('Mark Outreach');
if (!pipe.rows.length || !outr.rows.length) return [{ json: { ok: false, status: 502, page: JSON.stringify({ done: false, why: 'could not read the Pipeline or Outreach' }), cells: [] } }];
const ids = (S.ids || []).map(String);
const plan = inboxPlan([], pipe, outr, ibTable(null), CFG.today, { markSent: ids.map(id => ({ pid: id, name: (S.names || {})[id] || '' })), sentDate: S.date });
const write = !!(CFG.inbox || {}).write && CFG.write_enabled && !CFG.dry_run;
const results = [...plan.marks, ...(S.bad || []).map(b => ({ id: b, result: 'not a Pipeline ID; ignored' }))];
return [{ json: { ok: true, status: 200, date: S.date, write, results, changes: write ? plan.lines : plan.lines.map(l => 'preview only: ' + l), cells: write ? plan.cells : [] } }];
