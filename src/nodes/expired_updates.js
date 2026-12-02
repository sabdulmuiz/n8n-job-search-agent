// Expired, step 2 (score-v12): one cell write per change, on the Pipeline table's own range (read through Graph just
// before). Pipeline holds formulas, so only the Status and Notes cells of each row are written. A row is changed only
// if its Status is still Shortlisted, so a status you set yourself is never overwritten.
//@helpers
const R = $input.first().json || {};
const expired = $('Expired Rows').first().json.expired || [];
const liLinks = $('Expired Rows').first().json.li_links || [];   // Batch C: the LinkedIn URL cell, only while it is empty
const values = R.values || [];
const m = String(R.address || '').match(/^(.*)!\$?([A-Z]+)\$?(\d+)/);
if (!m || !values.length) return [];
const sheet = m[1].replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
const col0 = m[2].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, row0 = Number(m[3]);
const letter = i => { let n = col0 + i + 1, s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const head = values[0].map(h => lc(clean(h)));
const ci = name => head.indexOf(lc(name));
const [cId, cSt, cNo, cLi, cNa] = [ci('ID'), ci('Status'), ci('Notes'), ci('LinkedIn URL'), ci('Next Action')];
const pickUpd = $('Expired Rows').first().json.pick_updates || [];
if (cId < 0 || cSt < 0) return [];
const out = [];
if (cLi >= 0) for (const e of liLinks) {
  const i = values.findIndex((r, k) => k > 0 && String(r[cId]) === String(e.id));
  if (i < 0 || clean(values[i][cLi])) continue;
  out.push({ json: { sheet, address: `${letter(cLi)}${row0 + i}`, values: [[e.li_link]], id: e.id } });
}
for (const e of expired) {
  const i = values.findIndex((r, k) => k > 0 && String(r[cId]) === String(e.id));
  if (i < 0 || lc(clean(values[i][cSt])) !== 'shortlisted') continue;
  const row = row0 + i;
  out.push({ json: { sheet, address: `${letter(cSt)}${row}`, values: [[e.status || 'Expired']], id: e.id } });
  // 19 Nov 2026: a closed pick loses its APPLY TODAY mark (the next row moves up in this run's picks)
  if (cNa >= 0 && pickRankOf(values[i][cNa])) out.push({ json: { sheet, address: `${letter(cNa)}${row}`, values: [[pickBase(values[i][cNa])]], id: e.id } });
  if (cNo >= 0) {
    const note = e.note || `Expired ${CFG.today}: no longer on the company's board (job ID ${e.job_id}), set by agent.`;
    const old = clean(values[i][cNo]);
    out.push({ json: { sheet, address: `${letter(cNo)}${row}`, values: [[old ? old + '\n' + note : note]], id: e.id } });
  }
}
// score-v30: an Applied or later row whose posting closed: one Notes line, Status unchanged
for (const e of ($('Expired Rows').first().json.posting_closed || [])) {
  const i = values.findIndex((r, k) => k > 0 && String(r[cId]) === String(e.id));
  if (i < 0 || cNo < 0) continue;
  const old = String(values[i][cNo] == null ? '' : values[i][cNo]);
  if (/Posting closed \d{4}-\d{2}-\d{2}/.test(old) && /^Posting closed/.test(e.note) || old.includes(e.note)) continue;   // 27 Nov pm2: other notes once each
  out.push({ json: { sheet, address: `${letter(cNo)}${row0 + i}`, values: [[clean(old) ? old + '\n' + e.note : e.note]], id: e.id } });
}
// 27 Nov 2026 pm (approved by Muiz): a pick candidate scored again from its posting gets the new Fit Score (and Tier when it
// changed) and one Notes line. A cell is written only while it still holds what this run read, so a value you typed
// meanwhile is kept; a row whose Status is no longer open (Shortlisted, no Applied Date) is left alone.
const notesNow = new Map();   // Notes written above in this run, so the Pack line below adds to them instead of replacing them
const [cFit, cTier, cAp0] = [ci('Fit Score'), ci('Tier'), ci('Applied Date')];
for (const u of ($('Expired Rows').first().json.fit_updates || [])) {
  const i = values.findIndex((r, k) => k > 0 && String(r[cId]) === String(u.id));
  if (i < 0 || cFit < 0 || lc(clean(values[i][cSt])) !== 'shortlisted' || (cAp0 >= 0 && clean(values[i][cAp0]))) continue;
  if (cNo >= 0 && fitSetByMe(values[i][cNo])) continue;   // B4: "Fit set by me" in Notes: Muiz's fit, never changed
  const row = row0 + i, fitCur = clean(values[i][cFit]);
  if (fitCur !== clean(u.fit_old)) continue;   // changed since the run read it: yours, kept
  out.push({ json: { sheet, address: `${letter(cFit)}${row}`, values: [[u.fit_new]], id: u.id } });
  if (cTier >= 0 && u.tier_new && u.tier_new !== u.tier_old && clean(values[i][cTier]) === clean(u.tier_old))
    out.push({ json: { sheet, address: `${letter(cTier)}${row}`, values: [[u.tier_new]], id: u.id } });
  if (cNo >= 0) {
    const old = String(values[i][cNo] == null ? '' : values[i][cNo]);
    if (old.includes(`Re-scored from posting ${CFG.today}:`)) continue;
    const v = clean(old) ? old + '\n' + u.note : u.note;
    notesNow.set(i, v);
    out.push({ json: { sheet, address: `${letter(cNo)}${row}`, values: [[v]], id: u.id } });
  }
}
// Batch E: daily picks. The mark is worked out again from the cell as it is now, so text you typed meanwhile is kept.
// 2 Dec 2026 (C3): a candidate in the first `target` gets "PICK (n): <text>" (provisional) unless the fix task already gave it
// APPLY TODAY; a row that dropped out loses a PICK mark; an APPLY TODAY mark is removed only when the row can no longer be
// picked (drop_final). Marks are written only while the row is Shortlisted with no Applied Date. A Notes line (company
// limit, "Filled from 80-84") is added once.
const goneIds = new Set(expired.map(e => String(e.id)));
const cAp = ci('Applied Date');
if (cNa >= 0) for (const u of pickUpd) {
  const i = values.findIndex((r, k) => k > 0 && String(r[cId]) === String(u.id));
  if (i < 0 || goneIds.has(String(u.id))) continue;
  const row = row0 + i, cur = String(values[i][cNa] == null ? '' : values[i][cNa]);
  const open = lc(clean(values[i][cSt])) === 'shortlisted' && !(cAp >= 0 && clean(values[i][cAp]));
  const want = u.rank && open ? (pickIsFinal(cur) ? cur : pickMark(u.rank, pickBase(cur), true))
    : (pickIsProv(cur) || (pickIsFinal(cur) && (u.drop_final || !open))) ? pickBase(cur) : cur;
  if (want !== cur) out.push({ json: { sheet, address: `${letter(cNa)}${row}`, values: [[want]], id: u.id } });
  if (u.note_add && cNo >= 0) {
    const old = notesNow.has(i) ? notesNow.get(i) : String(values[i][cNo] == null ? '' : values[i][cNo]);
    const lines = String(u.note_add).split('\n').filter(l => l && !old.includes(l.replace(/ \d{4}-\d{2}-\d{2}.*$/, '')));
    if (lines.length) { const nv = (clean(old) ? old + '\n' : '') + lines.join('\n'); notesNow.set(i, nv); out.push({ json: { sheet, address: `${letter(cNo)}${row}`, values: [[nv]], id: u.id } }); }
  }
}
return out;
