// Follow-ups, step 2 (C1): one cell write per follow-up, on the Outreach table's own range (read through Graph just before).
// Outreach holds formulas, so only the Follow-up (draft) cell is written, and only while it and Follow-up Sent are still empty.
// A row is found by Name, Company and Linked Pipeline ID.
//@helpers
const R = $input.first().json || {};
const fu = $('Follow-up Rows').first().json.followups || [];
const values = R.values || [];
const m = String(R.address || '').match(/^(.*)!\$?([A-Z]+)\$?(\d+)/);
if (!m || !values.length) return [];
const sheet = m[1].replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
const col0 = m[2].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, row0 = Number(m[3]);
const letter = i => { let n = col0 + i + 1, s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const head = values[0].map(h => lc(clean(h)));
const ci = name => head.indexOf(lc(name));
const [cName, cCo, cPid, cDraft, cSent] = [ci('Name'), ci('Company'), ci('Linked Pipeline ID'), ci('Follow-up (draft)'), ci('Follow-up Sent')];
if (cName < 0 || cDraft < 0) return [];
const out = [];
for (const f of fu) {
  const i = values.findIndex((r, k) => k > 0 && clean(r[cName]) === clean(f.name) && clean(r[cCo]) === clean(f.company) && (cPid < 0 || String(r[cPid]) === String(f.pipeline_id)));
  if (i < 0 || clean(values[i][cDraft]) || (cSent >= 0 && clean(values[i][cSent]))) continue;
  out.push({ json: { sheet, address: `${letter(cDraft)}${row0 + i}`, values: [[f.text]], name: f.name } });
}
return out;
