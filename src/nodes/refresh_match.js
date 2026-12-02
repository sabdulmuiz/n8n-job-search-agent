// REFRESH NOTES, step 3 (score-v33): application confirmations for the picks' own rows only (code matching, as inbox tracking).
// A row before Applied becomes Applied, an empty Applied Date gets the email's date, and Notes gets "Applied: confirmation email
// <date>" once. Any row at Applied or later (fill_applied_statuses) with an empty Applied Date gets today, with Notes "Applied Date
// filled by refresh <date>: check" (the run's fill rule; a typed date is never changed). Nothing else changes (no rejections, no Outreach sync). Then each pick's "When:" verdict for notes.md.
// Email text is untrusted data.
//@helpers
//@inbox
const S = $('Refresh Start').first().json || {};
const tbl = n => { try { return ibTable($(n).first().json); } catch (e) { return ibTable(null); } };
const pipe = tbl('Refresh Pipeline'), outr = tbl('Refresh Outreach'), targ = tbl('Refresh Targets');
if (!pipe.rows.length) return [{ json: { ok: false, status: 502, page: JSON.stringify({ done: false, why: 'could not read the Pipeline' }), cells: [] } }];
const ctx = inboxContext(pipe, outr, targ);
let mails = [];
try { mails = $('Refresh Mail').all().map(i => i.json || {}).filter(m => m.id); } catch (e) { mails = []; }
const ids = new Set((S.ids || []).map(String));
const conf = mails.map(m => inboxMatch(m, ctx)).filter(m => !m.why && m.type === 'confirmation' && ids.has(String(m.pid)));
const plan = inboxPlan(conf, pipe, outr, targ, CFG.today, { confirmOnly: true, fillDate: CFG.today });
const write = !!(CFG.inbox || {}).write && CFG.write_enabled && !CFG.dry_run;
const newStatus = new Map();
for (const c of plan.cells) if (c.what === 'status') { const r = pipe.rows.find(x => pipe.cell(x, 'Status') === c.address); if (r) newStatus.set(String(clean(r.get('ID'))), c.values[0][0]); }
const picks = [...ids].map(id => {
  const r = pipe.rows.find(x => String(clean(x.get('ID'))) === id);
  if (!r) return { id, company: '', role: '', status: '', when: 'WAIT (not applied yet)', note: 'not in Pipeline' };
  const old = clean(r.get('Status')), st = write && newStatus.has(id) ? newStatus.get(id) : old;
  return { id, company: clean(r.get('Company')), role: clean(r.get('Role')), status: st, when: noteVerdict(st), old_status: old, status_cell: pipe.cell(r, 'Status') };
});
return [{ json: { ok: true, status: 200, date: S.date, write, mails_read: mails.length, confirmations: conf.map(m => ({ id: m.pid, company: m.company, date: m.date })),
  changes: write ? plan.lines : plan.lines.map(l => 'preview only: ' + l), picks, cells: write ? plan.cells : [] } }];
