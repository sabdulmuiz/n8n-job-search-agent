// HUNTER FALLBACK, step 2: keep only companies where the free Email Count shows people in the wanted departments.
//@helpers
const picks = $('Pick Domain Searches').all().map(i => i.json);
const out = [];
$input.all().forEach((it, i) => {
  const p = picks[i]; if (!p) return;
  const d = ((it.json || {}).data || {});
  const dept = d.department || {};
  const n = String(p.departments).split(',').reduce((a, k) => a + (Number(dept[k.trim()]) || 0), 0);
  if (n > 0) out.push({ json: { ...p, known: n } });
});
return out.length ? out : [{ json: { skip: true } }];
