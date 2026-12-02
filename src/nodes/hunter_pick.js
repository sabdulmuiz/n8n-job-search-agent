// HUNTER FALLBACK, step 1: Tier A roles where Google found no contact, best first, up to the daily cap and
// within what today's Hunter budget leaves after the Tier A contact lookups.
// Not in dry runs. The next node asks Hunter's free Email Count before any credit is spent.
//@helpers
const H = CFG.hunter_domain_search || {};
const results = $('Collect Company Results').first().json.results || [];
const capHeld = salesCapHeld(results);   // score-v16: SALES roles over the run's cap spend no Hunter credits
const need = results.flatMap(r => r.contact_needed || []).filter(j => CFG.caps.hunter_tiers.includes(j.tier) && !capHeld.has(j.job_link));
need.sort((a, b) => techCo(b) - techCo(a) || trackRank(a.track) - trackRank(b.track) || b.fit_score - a.fit_score || toolCount(b) - toolCount(a) || (b.favoured || 0) - (a.favoured || 0) || (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.market_rank - b.market_rank || a.age_days - b.age_days || b.fit_score - a.fit_score);
// credit pacing: Tier A contact lookups come first. Count the lookups Prioritise will make, and run the
// Domain Search only if at least 2 credits of today's budget are left after them; otherwise one Holds row per role.
const acct = hunterAccount();
const cands = results.flatMap(r => r.candidates || []).filter(c => (CFG.draft_tiers || ['A']).includes(c.tier) && !capHeld.has(c.job_link));
const lookups = acct ? plannedLookups(cands, contactFilters(), Math.min(CFG.caps.hunter_daily_cap, acct.budget)) : 0;
const plan = hunterBackupPlan(acct, lookups, H);
if (!H.enabled || CFG.dry_run || !need.length) return [{ json: { skip: true } }];
// the roles the search would cover: one per company, best first, up to the daily cap
const seenCo = new Set(), picked = [];
for (const j of need) {
  const key = j.domain || lc(j.company);
  if (seenCo.has(key)) continue;            // one search per company
  seenCo.add(key);
  picked.push(j);
  if (picked.length >= (H.daily_cap || 1)) break;
}
if (plan.searches < 1) {
  const why = `Backup company-wide search skipped: today's Hunter budget is ${acct.budget} credit${acct.budget === 1 ? '' : 's'} (${acct.left} left, reset on ${acct.reset}), `
    + `${lookups} went to Tier A contact lookups first, and it needs at least ${HUNTER_BACKUP_MIN} left. No contact found: look on LinkedIn yourself.`;
  return [{ json: { skip: true, lookups_first: lookups, holds: picked.map(j => holdRow(j.company, j.role, 'contact search', why, j.domain, j.job_link)) } }];
}
return picked.slice(0, plan.searches).map(j => ({ json: { job: j, query: j.domain ? 'domain=' + encodeURIComponent(j.domain) : 'company=' + encodeURIComponent(j.company),
  departments: (H.departments || {})[j.track] || 'hr,management' } }));
