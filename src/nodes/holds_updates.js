// Holds hygiene (score-v23), step 2: one write per waiting role already listed (one range per row since 20 Nov 2026), on the Holds table's own range (read through
// Graph just before). The row's Date, Reason and Run ID are rewritten (Holds has no formulas), only while its Stage is still
// "not scored" and its Job Link is the same role; a role listed twice keeps its last row up to date.
//@helpers
const R = $input.first().json || {};
const ups = $('Holds Rows to Update').first().json.holds_update || [];
const values = R.values || [];
const m = String(R.address || '').match(/^(.*)!\$?([A-Z]+)\$?(\d+)/);
if (!m || !values.length) return [];
const sheet = m[1].replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
const col0 = m[2].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, row0 = Number(m[3]);
const letter = i => { let n = col0 + i + 1, s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const head = values[0].map(h => lc(clean(h)));
const ci = name => head.indexOf(lc(name));
const [cDate, cStage, cReason, cLink, cRun] = [ci('Date'), ci('Stage'), ci('Reason'), ci('Job Link'), ci('Run ID')];
if ([cDate, cStage, cReason, cLink].some(i => i < 0)) return [];
// 20 Nov 2026: one write per row (Date to Run ID as one range, the cells between kept as read; Holds has no formulas), and
// only when a value changes: run 711 sent 447 single-cell writes and Graph answered 429 to every one
const out = [];
const last = Math.max(cDate, cReason, cRun);
for (const u of ups) {
  let i = -1;
  for (let k = values.length - 1; k > 0; k--) if (lc(clean(values[k][cStage])) === 'not scored' && canonUrl(clean(values[k][cLink])) === u.link_key) { i = k; break; }
  if (i < 0) continue;
  const row = row0 + i, cur = values[i].slice(cDate, last + 1);
  const next = cur.slice();
  next[0] = xlDate(u.date); next[cReason - cDate] = String(u.reason || '').slice(0, 2000);
  if (cRun >= 0) next[cRun - cDate] = u.run_id || '';
  if (next.every((v, j) => String(v == null ? '' : v) === String(cur[j] == null ? '' : cur[j]))) continue;
  out.push({ json: { sheet, address: `${letter(cDate)}${row}:${letter(last)}${row}`, values: [next], link: u.link_key, company: clean(values[i][head.indexOf('company')] || '') } });
}
return out;
