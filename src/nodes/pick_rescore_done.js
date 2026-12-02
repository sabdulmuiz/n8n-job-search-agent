// 27 Nov 2026 (fix item 4): the re-score results for pick candidates with no text. One entry per row tried: ok (Tier A and fit at
// least fill_min_fit after scoring from the posting's text, no hold) or not, with the stage (fetch, text check, scoring) and why.
// Build Run Output reads it: an ok row counts as having its text (and the text is kept in pick_texts.json); any other is skipped today.
//@helpers
const DP = CFG.daily_picks || {};
const list = [];
let note = '';
for (const it of $input.all()) {   // Loop Rescore's "done" output: a Rescore Gates result, or a row passed through with its reason
  const g = it.json || {}, pr = g.pick_rescore;
  if (!pr) { note = note || clean(g.why || ''); continue; }
  if (pr.stage) { list.push(pr); continue; }
  const role = (g.roles_out || [])[0], hold = (g.holds || []).find(h => h);
  if (role) {
    const ok = String(role.tier) === String(DP.tier || 'A') && Number(role.fit_score) >= Number(DP.fill_min_fit || DP.min_fit || 85);
    list.push({ ...pr, ok, stage: 'scoring', fit: role.fit_score, tier: role.tier, why: ok ? '' : `now Tier ${role.tier}, fit ${role.fit_score}` });
  } else list.push({ ...pr, ok: false, stage: 'scoring', why: clean(hold ? (hold.reason || '') : 'not scored').slice(0, 140) });
}
return [{ json: { rescored: list, note } }];
