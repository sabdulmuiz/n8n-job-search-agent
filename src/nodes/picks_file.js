// Daily picks file (Batch E, apply-v1): picks_<date>.json in files_dir, for the 08:45 pack task (live runs only). It holds
// each pick's rank, IDs and links, CV Version, salary, sponsor status, pack folder, contact and the job text.
// A later run the same day writes the file again with its own picks.
// 18 Nov 2026: a pick carried over from an earlier run has no job text in this run, so each pick's text is also kept in
// pick_texts.json (read by Read Pick Texts just before; by Pipeline ID, then job link) and filled back from there. A pick whose
// text is still missing or short (jd_min_chars) is marked jd_short, and the pack task reads its job page again.
//@helpers
const dir = clean((CFG.sponsor_check || {}).files_dir).replace(/\/+$/, '');
const B = $('Build Run Output').first().json || {};
if (!dir || CFG.dry_run || !B.write || !B.picks_file) return [];
const DP = CFG.daily_picks || {}, minC = Number(DP.jd_min_chars || 600), keepDays = Number(DP.jd_keep_days || 30);
let store = {};
try { const b = ($input.first() || {}).binary; if (b && b.data) store = JSON.parse((await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8')) || {}; } catch (e) { store = {}; }
if (!store || typeof store !== 'object' || Array.isArray(store)) store = {};
const keyOf = p => 'id:' + String(p.id), linkKey = p => p.job_link ? 'link:' + canonUrl(p.job_link) : '';
const picks = (B.picks || []).map(p => {
  const saved = store[keyOf(p)] || (linkKey(p) && store[linkKey(p)]) || null;
  const jd = String(p.jd || '').length >= String((saved && saved.jd) || '').length ? String(p.jd || '') : String(saved.jd || '');
  return { ...p, jd, jd_from: jd && jd === String(p.jd || '') ? 'this run' : jd ? 'saved ' + (saved.date || '') : '', jd_short: jd.length < minC };
});
// the store: today's picks first, then earlier entries still within jd_keep_days
const cutoff = Date.parse(CFG.today + 'T00:00:00Z') - keepDays * 86400000, next = {};
for (const p of picks) if (p.jd) { const v = { jd: p.jd, date: CFG.today, company: p.company, role: p.role }; next[keyOf(p)] = v; if (linkKey(p)) next[linkKey(p)] = v; }
// 20 Nov 2026: this run's Tier A candidates' texts too, so a candidate can become a pick on a later day
// 27 Nov 2026: a re-scored candidate keeps its result (rescore: date, ok, fit, why); a failed one is kept with no text, so it is not read again for retry_days
for (const c of (B.picks_file.cand_texts || [])) { const p = { id: c.id, job_link: c.job_link }; const v = { jd: c.jd, date: CFG.today, company: c.company, role: c.role, ...(c.rescore ? { rescore: c.rescore } : {}) };
  if (!next[keyOf(p)] || c.rescore) next[keyOf(p)] = { ...(next[keyOf(p)] || {}), ...v, jd: v.jd || (next[keyOf(p)] || {}).jd || '' };
  if (linkKey(p) && !next[linkKey(p)] && v.jd) next[linkKey(p)] = v; }
for (const [k, v] of Object.entries(store)) if (!next[k] && v && (v.jd || v.rescore) && Date.parse(String(v.date || '') + 'T00:00:00Z') >= cutoff) next[k] = v;
const file = { ...B.picks_file, picks, cand_texts: undefined };
const name = `picks_${CFG.today}.json`;
const bin = (obj, fileName) => ({ data: { data: Buffer.from(JSON.stringify(obj, null, 1)).toString('base64'), mimeType: 'application/json', fileName } });
return [{ json: { path: dir + '/' + name, picks: picks.length, jd_short: picks.filter(p => p.jd_short).length }, binary: bin(file, name) },
  { json: { path: dir + '/pick_texts.json', entries: Object.keys(next).length }, binary: bin(next, 'pick_texts.json') }];
