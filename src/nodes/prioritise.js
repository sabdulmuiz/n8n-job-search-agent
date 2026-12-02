// PRIORITISE (code), adapted from Tim Scheuer's prioritise.mjs and assign_test_variant.mjs (MIT).
// Fit and priority are different: order = tier, then your Job Links, then market priority, then freshness, then fit.
// Only roles in draft_tiers get an outreach draft; one draft per person (their best role).
// People already in your Outreach tab, or on Suppression, are not drafted again.
// No company domain: Hunter is asked by LinkedIn profile instead of name + domain.
// Hunter lookups go to the best contacts first, within hunter_tiers and hunter_daily_cap.
// Ask Variant (1 or 2): frozen FNV-1a hash of [test_round, group, company domain], fixed for the round.
//@helpers
const results = $('Collect Company Results').first().json.results;
const F = contactFilters();   // Suppression list and your Outreach tab: anyone there is not drafted again
const variant = domainKey => {
  const key = JSON.stringify([CFG.ab_test.test_round, 'job-search', lc(domainKey).replace(/^www\./, '')]);
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return ['1', '2'][h % 2];   // Ask Variant 1 or 2
};
let hunterExtra = [];
try { hunterExtra = $('Use Hunter Contacts').first().json.extra || []; } catch (e) {}   // contacts from the Hunter fallback
const capHeld = salesCapHeld(results);   // score-v16: SALES roles over the run's cap get no Hunter lookup or draft
const all = [...results.flatMap(r => r.candidates), ...hunterExtra].filter(c => (CFG.draft_tiers || ['A']).includes(c.tier) && !capHeld.has(c.job_link));
all.sort(byContactPriority);
const hunterPicked = new Set();
// credit pacing: lookups within the lower of hunter_daily_cap and the run's Hunter budget. They come first:
// the backup Domain Search ran only on what they leave (Pick Domain Searches), so it never takes their credits.
const acct = hunterAccount();
let domainSearches = 0; try { domainSearches = $('Hunter Domain Search').all().length; } catch (e) {}
const lookupCap = hunterLookupCap(acct, CFG.caps.hunter_daily_cap, domainSearches * ((CFG.hunter_domain_search || {}).limit || 1));
const overBudget = acct && lookupCap < CFG.caps.hunter_daily_cap;
const people = new Set();
const out = [];
for (const c of all) {
  const h = handleOf(c.linkedin_url);
  if (people.has(h)) continue;              // one draft per person: their best role (the other roles show the contact in Pipeline)
  people.add(h);
  const suppressed = blockedReason(c, F);
  let hunter = false, hunter_note = '';
  const pre_holds = [...(c.pre_holds || [])];
  if (suppressed) hunter_note = 'not checked (' + suppressed + ')';
  else if (c.prefilled) hunter_note = 'from Hunter Domain Search';
  else if (CFG.dry_run) hunter_note = 'not checked (dry run)';
  else if (!CFG.caps.hunter_tiers.includes(c.tier)) hunter_note = `not checked (Tier ${c.tier} not in hunter_tiers)`;
  else if (hunterPicked.size >= lookupCap && overBudget) {
    hunter_note = `not checked (Hunter budget: ${acct.left} credits left until ${acct.reset}, ${acct.budget} a day)`;
    pre_holds.push(holdRow(c.company, c.role, 'email lookup', `Hunter budget reached (${acct.left} credits left, reset on ${acct.reset}: ${acct.budget} a day), so ${c.contact_name} was not looked up in Hunter. LinkedIn only.`, c.domain, c.job_link));
  }
  else if (hunterPicked.size >= lookupCap) hunter_note = `not checked (hunter_daily_cap ${CFG.caps.hunter_daily_cap} reached)`;
  else { hunter = true; hunterPicked.add(h); }
  // an Other role (score-v10) is drafted only when Hunter credits were left after this run's roles in your markets
  // (they come first in this order); otherwise it stays in Pipeline with its contact and no draft
  const other_no_draft = isOther(c) && !c.prefilled && !suppressed && CFG.caps.hunter_tiers.includes(c.tier) && !hunter && !CFG.dry_run
    ? `Market Other (${clean(c.location_note) || 'outside your markets'}): no draft, the Hunter credits went to roles in your markets first` : '';
  out.push({ json: { ...c, priority_rank: out.length + 1, suppressed, hunter, hunter_note, pre_holds, other_no_draft,
    variant_id: variant(c.domain || c.company), test_round: CFG.ab_test.test_round } });
}
return out.length ? out : [{ json: { sentinel: true } }];
