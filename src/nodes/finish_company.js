// One result per company (reached from "no fresh role" or after the gates). The loop collects these.
// It carries what Build Run Output needs for Pipeline (roles), Outreach (candidates) and Target Companies.
const s = $input.first().json;
return [{ json: { company_result: {
  company: s.company, tc_name: s.tc_name || '', tc_status: s.tc_status || '', source: s.source || 'targets', role_first: !!s.role_first,
  domain: s.domain, market: s.market, tracks: s.tracks || [], pinned_only: !!s.pinned_only,
  discovered: (s.discovered || []).map(d => ({ title: d.title, link: d.link, board: d.board, market: d.market, location: d.location || '', snippet: d.snippet || '', found_by: d.found_by || '' })),
  board_pages: s.board_pages || [], li_company: s.li_company || '',
  autofill: s.autofill || null, autofill_board_ok: s.autofill_board_ok || '', autofill_board_why: s.autofill_board_why || '', guessed_board_ok: s.guessed_board_ok || '',
  holds: s.holds || [],
  // score-v10: scoring failed (both models, after retries) for some role: the company is not marked Researched, so the next run tries again
  scoring_failed: !!s.parse_failed || !!s.model_limited || !!s.topup_cut || (s.holds || []).some(h => h.stage === 'scoring' && /parse failed|model limit/.test(h.reason)),
  model_limited: !!s.model_limited, budget_deferred: !!s.budget_deferred, topup_cut: !!s.topup_cut, topup: s.topup || 0,
  disc_seen: s.disc_seen || [], about_text: s.about_text || '', board_name: s.board_name || '', board_about: s.board_about || '',
  candidates: s.candidates_out || [],
  contact_needed: s.contact_needed || [],
  roles: s.roles_out || [],
  stats: {
    fresh_roles: (s.postings || []).length,
    has_roles: !!s.has_roles,
    scored: !!s.scored,
    roles_scored: s.roles_scored || 0,
    already_in_pipeline: (s.filter_counts || {}).already_tracked || 0,
    tier_a: s.tier_a || 0, tier_b: s.tier_b || 0, contact_found: s.contact_found || 0,
    llm_calls: (s.stats || {}).llm_calls || 0,
    llm_fallbacks: (s.stats || {}).llm_fallbacks || 0,
    serper_searches: (s.stats || {}).serper_searches || 0
  }
} } }];
