// 20 Nov 2026: what Update Holds could not write. Graph throttles (429) or is busy (503) on large batches: Update Holds is paced
// (one write every 0.7 s) with 5 tries, and any row still not written after that is listed here in one Holds row
// "(holds update)", so a failed batch is never silent. All written = no item.
//@helpers
let total = 0, failed = 0;
const codes = new Map(), cos = [];
for (const it of $input.all()) {
  const j = it.json || {};
  total++;
  if (!j.error) continue;
  failed++;
  const e = j.error, c = String((e && (e.httpCode || e.status || (e.message || '').match(/\b(4\d\d|5\d\d)\b/)?.[1])) || 'error');
  codes.set(c, (codes.get(c) || 0) + 1);
}
if (!failed) return [];
const reason = `Holds rows updated in place: ${failed} of ${total} writes failed after 5 tries (` + [...codes].map(([c, n]) => `HTTP ${c} x${n}`).join(', ')
  + `). Those waiting rows keep their old Date and Reason; the next run updates them again.`;
const h = holdRow('(holds update)', '', 'clean-up', reason, '', '');
return [{ json: { 'Date': xlDate(h.date), 'Company': h.company, 'Role': h.role, 'Stage': h.stage, 'Reason': reason.slice(0, 2000), 'Job Link': '', 'Domain': '', 'Run ID': h.run_id } }];
