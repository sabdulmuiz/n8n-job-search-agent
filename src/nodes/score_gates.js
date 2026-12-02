// GATES (code): the model scored; code decides. Validate the JSON, re-sum the points, set tiers,
// apply the eligibility gate, then the contact gate. A high score never overrides a failed gate.
// Every role that passes fit + eligibility goes to Pipeline (roles_out); the contact gate only decides
// whether it has a contact for Outreach. A role without one keeps the reason in its Notes.
//@helpers
const s = $input.first().json;            // state + the reply chosen by Check Score Reply
const r = s.llm_response || {};
const holds = [...s.holds];
const stats = { ...s.stats, llm_calls: s.stats.llm_calls + (s.llm_attempts || 1), llm_fallbacks: s.llm_fallback_count || 0, llm_ms: Date.now() - s.llm_started_ms };
const { llm_body, llm_response, ...state } = s;
const done = extra => [{ json: { ...state, holds, stats, candidates_out: [], ...extra } }];

// 1. parse + schema check (never write a half-empty row)
let out = null, why = '';
if (!s.llm_ok) why = 'parse failed (' + (s.llm_log || []).join('; ') + ')';
else if (r.error) why = 'LLM error: ' + String(r.error.message || r.error).slice(0, 150);
else {
  const txt = String((((r.choices || [])[0] || {}).message || {}).content || '').replace(/```json|```/g, '').trim();
  try { const m = txt.match(/\{[\s\S]*\}/); out = JSON.parse(m ? m[0] : txt); } catch (e) { why = 'parse failed: not valid JSON'; }
  if (out && !Array.isArray(out.postings)) { why = 'parse failed: no postings array'; out = null; }
}
if (!out) {
  s.postings.forEach(p => holds.push(holdRow(s.company, p.title, 'scoring', why + '. Retried next run: the company stays due, and freshness counts from today. ' + p.url, s.domain, p.url)));
  return done({ scored: false, parse_failed: true });
}
// score-v24: the model sometimes puts fit_score, eligibility_flags, missing_info or contacts inside "criteria" instead of
// beside it (Groq, 16 Nov). They are moved back out, so a flag such as "security clearance required" is never lost.
out.postings = repairPostings(out.postings, CFG.rubric.map(k => k.key));   // score-v30: a postings array split into pieces is folded back
const LIFT = ['fit_score', 'fit_reason', 'eligibility_flags', 'missing_info', 'contacts'];
const emptyish = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
for (const x of out.postings) {
  if (!x || !x.criteria || typeof x.criteria !== 'object') continue;
  for (const k of LIFT) if (k in x.criteria) { if (emptyish(x[k])) x[k] = x.criteria[k]; delete x.criteria[k]; }
  if (!x.job_id && x.criteria.job_id) { x.job_id = x.criteria.job_id; delete x.criteria.job_id; }
}
const byId = new Map(out.postings.filter(x => x && x.job_id).map(x => [String(x.job_id), x]));
const candidates_out = [];
const contact_needed = [];   // roles that passed fit + eligibility but have no contact: the Hunter fallback may help
const roles_out = [];        // every role that passed fit + eligibility: one Pipeline row each
let tierA = 0, tierB = 0, contactFound = 0, roles_scored = 0;
const base = (p, tier, fit, m, missing, codeNote) => ({
  company: s.company, domain: s.domain, startup: s.startup, sector: s.sector || '', favoured: s.favoured ? 1 : 0, track: p.track, market: p.job_market, market_rank: p.market_rank,
  role: p.title, job_link: p.url, apply_url: p.apply_url || p.url, pinned: !!p.pinned, found_via: p.found_via || 'job board scan', found_by: p.found_by || '', li_link: p.li_link || '', job_id: p.job_id, posted_date: p.posted_date, age_days: p.age_days, date_source: p.date_source,
  description: String(p.description || '').slice(0, 1500), jd_text: String(p.description || '').slice(0, ((CFG.daily_picks || {}).jd_chars) || 20000),   // Batch E: the pack task's copy
  linkedin_name: s.linkedin_name, tools: toolsIn(p.title + ' ' + p.description),
  tier, fit_score: fit, fit_raw: m.fit_raw, fit_reason: clean(m.fit_reason) + codeNote, eligibility_flags: '', missing_info: missing.join('; '),
  contact_market: p.job_market, score_model: s.llm_model_used,
  visa: visaOf(p.title + '. ' + p.description), ...((pf => ({ salary: pf.text, pay_note: [pf.note, lowPayWhy(p.title, pf.text, p.job_market)].filter(Boolean).join(' ') }))(payFmt(p.salary || salaryOf(p.description), p.job_market, p.title + '. ' + String(p.description || '')))), location_note: p.location_note || '', flag_note: m.flag_note || '',
  track_note: m.track_note || '', seniority_note: m.seniority_note || '', agency: m.agency || '',
  lang_pref: (m.lang_pref || []).length ? 1 : 0, lang_note: langNote(m.lang_pref || []), reposted: p.reposted ? 1 : 0, repost_note: p.reposted ? 'Reposted on LinkedIn' : '', snippet_note: p.snippet_only ? "Scored from Google's snippet only: the score may be low, check the posting." : (p.source_note || '') });
// eligibility flags: only nationality, a security clearance, a language you don't speak, no sponsorship where you need it, or more
// years than max_years_required hold a role. Any other flag goes to Notes; years within the cap are met.
const guessType = t => /clearance/i.test(t) ? 'clearance' : /national|citizen|passport/i.test(t) ? 'nationality' : /sponsor|right to work|work permit/i.test(t) ? 'sponsorship' : /\d\s*\+?\s*years?/i.test(t) ? 'years' : 'other';
const sortFlags = (raw, market) => {
  const block = [], note = [], pref = [];
  for (const f of Array.isArray(raw) ? raw : []) {
    const obj = f && typeof f === 'object';
    const quote = clean(obj ? (f.quote || f.text || '') : f);
    if (!quote) continue;
    let type = obj ? lc(clean(f.type)) : guessType(quote);
    if (!['nationality', 'clearance', 'language', 'sponsorship', 'years'].includes(type)) type = 'other';
    if (type === 'years') {
      const n = Number.isInteger(Number(f && f.years)) && Number(f.years) > 0 ? Number(f.years)
        : Number((quote.match(/(\d{1,2})\s*\+?\s*(?:-|–|to)?\s*(?:\d{1,2})?\s*\+?\s*years?/i) || [])[1]);
      if (!n) note.push(quote);
      else if (n > CFG.max_years_required) block.push(`years: ${n}+ required (max ${CFG.max_years_required}): "${quote}"`);
      continue;
    }
    if (type === 'language') {
      // a language you speak is no blocker; "preferred" or "a plus" keeps the role with a note; required names the language
      const langs = languagesIn(quote);
      if (!langs.length && (CFG.languages_spoken || []).some(l => hasWord(quote, l))) continue;
      if (LANG_PREFER.test(quote)) { pref.push(...langs); continue; }
      block.push(`language: ${langs.length ? langs.join(' and ') : 'a language you do not speak'} required ("${quote}")`);
      continue;
    }
    if (type === 'other' || (type === 'sponsorship' && !(CFG.markets[market] || {}).needs_sponsorship)) { note.push(quote); continue; }
    block.push(`${type}: "${quote}"`);
  }
  return { block, pref, note: note.length ? `Check yourself (model flagged, not a blocker): ${note.join('; ')}.` : '' };
};
const candByN = new Map((s.candidates || []).map(c => [c.n, c]));
// score-v10: a found contact must be in the role's own team and region (their headline: the result title, the model's
// reading of their role, and the snippet up to its first "·"). Your Contact's LinkedIn and people named in the posting are not checked.
const headOf = (cand, ct) => [cand.title, clean(ct.role), String(cand.snippet || '').split('·')[0].slice(0, 120)].join(' | ');
const teamWhy = (cand, ct, p) => contactTeamWhy(headOf(cand, ct), p.title, p.track);
const regionWhy = (cand, ct, p) => contactRegionWhy(headOf(cand, ct), p.job_market, p.job_region, `${p.title} ${p.location || ''}`);   // score-v16: the role's own region

for (const p of s.postings) {
  const m = byId.get(p.job_id);
  // schema: every rubric key with integer points in range
  const bad = !m || !m.criteria || CFG.rubric.some(k => {
    const v = m.criteria[k.key]; const pts = v && Number(v.points);
    return !v || !Number.isFinite(pts) || pts < 0 || pts > k.max || Math.round(pts) !== pts;
  });
  if (bad) { holds.push(holdRow(s.company, p.title, 'scoring', 'parse failed: posting missing or criteria out of schema. Retried next run: the company stays due, and freshness counts from today. ' + p.url, s.domain, p.url)); continue; }
  roles_scored++;
  // track and seniority decided in code (score-v4, v6, v7); skills and domain are the model's points; code sums them
  const maxOf = key => (CFG.rubric.find(k => k.key === key) || {}).max || 0;
  const trk = trackFromText(p.title, p.description, s.tracks, s.sector);
  if (trk) p.track = trk.track;
  const sen = seniorityPoints(p.title, yearsAsked(m.eligibility_flags, p.description), maxOf('seniority_fit'));
  const pts = Object.fromEntries(CFG.rubric.map(k => [k.key, Number(m.criteria[k.key].points)]));
  const modelSum = Object.values(pts).reduce((a, b) => a + b, 0);
  pts.track_match = trk ? maxOf('track_match') : 0;
  pts.seniority_fit = sen.points;
  const rawFit = Object.values(pts).reduce((a, b) => a + b, 0);
  // score-v42: eligibility, seniority and experience-match adjustments in code (fitAdjust), after the model's points
  const adj = fitAdjust({ title: p.title, text: p.description, market: p.job_market, salary: payFmt(p.salary || salaryOf(p.description), p.job_market, p.title + '. ' + String(p.description || '')).text,
    nl_sponsor: s.nl_sponsor, years: yearsAsked(m.eligibility_flags, p.description), company: s.company });
  if (adj.hold) { holds.push(holdRow(s.company, p.title, 'eligibility', `${adj.hold}. ${p.url}`, s.domain, p.url)); continue; }
  const fit = Math.max(0, rawFit + adj.total);
  m.fit_raw = rawFit;
  const { block: flags, note: flagNote, pref: modelPref } = sortFlags(m.eligibility_flags, p.job_market);
  m.lang_pref = [...new Set([...(p.lang_pref || []), ...modelPref])];
  const missing = [...(Array.isArray(m.missing_info) ? m.missing_info : []).map(clean).filter(Boolean), ...adj.missing];
  let tier = fit >= CFG.tiers.A ? 'A' : fit >= CFG.tiers.B ? 'B' : 'Skip';
  // the model's own points (skills + domain) must reach a minimum too (score-v5)
  const modelPts = pts.skills_overlap + pts.domain_relevance, modelMax = maxOf('skills_overlap') + maxOf('domain_relevance');
  const mm = CFG.model_min || { A: 0, B: 0 };
  const lowModel = modelPts < mm.B ? `skills/domain too low (${modelPts}/${modelMax})` : '';
  let model_note = '';
  if (lowModel) tier = 'Skip';
  else if (tier === 'A' && modelPts < mm.A) { tier = 'B'; model_note = `Tier B at most: skills/domain ${modelPts}/${modelMax} (Tier A needs ${mm.A}).`; }
  // a senior title with no years stated reaches Tier B at most (score-v7); its "check the level" note stays
  if (sen.cap_b && tier === 'A') { tier = 'B'; model_note = [model_note, `Tier B at most: ${/manager/.test(sen.why) ? 'manager' : 'senior'} title with no years stated.`].filter(Boolean).join(' '); }
  // C3: a recruitment agency's posting (the employer is not named) reaches Tier B at most, with a note
  const agW = agencyWhy(s.company, p.title, p.description);
  if (agW && tier === 'A') { tier = 'B'; model_note = [model_note, `Tier B at most: recruitment agency, employer not named (${agW}).`].filter(Boolean).join(' '); }
  else if (agW) model_note = [model_note, `Recruitment agency posting (${agW}): the employer is not named.`].filter(Boolean).join(' ');
  // 27 Nov 2026: the posting's text introduces another employer than the company field: an agency or job-board posting,
  // Tier B at most, with a note naming the real employer
  const otherEmp = !agW ? otherEmployer(s.company, p.description) : '';
  if (otherEmp && tier === 'A') { tier = 'B'; model_note = [model_note, `Tier B at most: the posting's text names another employer (${otherEmp}), so ${s.company} looks like an agency or job board. Apply through ${otherEmp} if you can.`].filter(Boolean).join(' '); }
  else if (otherEmp) model_note = [model_note, `The posting's text names another employer (${otherEmp}): ${s.company} looks like an agency or job board.`].filter(Boolean).join(' ');
  // no Tier A without a track match: the title (or the description's opening) names none of your tracks
  let track_note = '';
  if (!trk && tier === 'A') {
    tier = 'B';
    const said = clean((m.criteria.track_match || {}).evidence).slice(0, 120);
    track_note = `Tier B at most: the title matches none of your tracks${said ? ` (model: ${said})` : ''}.`;
  }
  // score-v42: Tier A needs an adjusted fit of fit_adjust.tier_a_min (85)
  const taMin = (CFG.fit_adjust || {}).enabled ? ((CFG.fit_adjust || {}).tier_a_min || 0) : 0;
  if (tier === 'A' && fit < taMin) { tier = 'B'; track_note = [track_note, `Tier B at most: fit ${fit} under ${taMin}${adj.total ? ` after adjustments (${rawFit} ${adj.total})` : ''}.`].filter(Boolean).join(' '); }
  const codeWhy = `track ${trk ? `${trk.track} ("${trk.keyword}" in the ${trk.from})` : 'none'}, seniority ${sen.points}: ${sen.why}`;
  // what code decided goes in Fit Reason (and a fit-gate hold); labels stay short
  // the model's own total, only when it gave one and it differs (a missing total is not shown: score-v7)
  const said = m.fit_score === '' || m.fit_score == null ? NaN : Number(m.fit_score);
  const codeNote = ` [code: ${codeWhy}${Number.isFinite(said) && said !== rawFit ? `; model said ${said}` : ''}]${adj.note ? ` [${adj.note}; raw ${rawFit}]` : ''}`;
  m.track_note = [track_note, model_note].filter(Boolean).join(' ');
  m.agency = agW || (otherEmp ? `the posting's text names another employer (${otherEmp})` : '');   // 20 Nov 2026: an agency's company is never added to Target Companies (Build Run Output)
  m.seniority_note = sen.note || '';
  const label = `fit ${fit}`;
  const why = fit < CFG.tiers.B ? `${label} < ${CFG.tiers.B}${lowModel ? '; ' + lowModel : ''}` : `${label}, but ${lowModel}`;   // why a role is held
  // eligibility gate, then fit gate (each must pass on its own). Eligibility first (score-v6): a hard blocker
  // (a required language, more years than the cap, nationality, clearance) is the reason you need to see.
  // your Job Link scored from Google's snippet only: a low score may just be missing information
  if (tier === 'Skip' && p.pinned && p.snippet_only && !flags.length) { holds.push(holdRow(s.company, p.title, 'check yourself', `Scored from Google's snippet only (${why}): the score may be low, check the posting`, s.domain, p.url)); continue; }
  if (flags.length) { holds.push(holdRow(s.company, p.title, 'eligibility', `${tier === 'Skip' ? 'Skip' : 'Tier ' + tier} (${label}) and eligibility flag: ${flags.join('; ')}`, s.domain, p.url)); continue; }
  // score-v11: code's own reading of the years asked: more than max_years_required is held whatever the model said
  const yrsAsked = yearsAsked(m.eligibility_flags, p.description);
  if (Number.isFinite(yrsAsked) && yrsAsked > CFG.max_years_required) { holds.push(holdRow(s.company, p.title, 'eligibility', `${tier === 'Skip' ? 'Skip' : 'Tier ' + tier} (${label}): asks ${yrsAsked}+ years (max ${CFG.max_years_required}). ${p.url}`, s.domain, p.url)); continue; }
  const yrRange = yearsRangeSenior(p.title, p.description);   // 21 Nov 2026 (approved by Muiz): "3 to 5 years" on a Manager/Head/Lead/Senior title
  if (yrRange) { holds.push(holdRow(s.company, p.title, 'eligibility', `${tier === 'Skip' ? 'Skip' : 'Tier ' + tier} (${label}): ${yearsRangeReason(yrRange)}. ${p.url}`, s.domain, p.url)); continue; }
  if (tier === 'Skip') { holds.push(holdRow(s.company, p.title, 'fit gate', `Skip: ${why}. ${clean(m.fit_reason)}${codeNote}`, s.domain, p.url)); continue; }
  if (tier === 'A') tierA++; else tierB++;
  m.flag_note = flagNote;
  // contact gate, for each person the model picked (up to 3): the URL must have appeared in the results, the
  // pre-screen must show company + market, and the name must match
  const picks = (Array.isArray(m.contacts) ? m.contacts : [m.contact]).filter(c => c && typeof c === 'object').slice(0, 3);
  const checked = picks.map((ct, i) => {
    const cand = candByN.get(Number(ct.result));
    let why = '';
    if (!cand || !s.links[cand.handle]) why = 'picked result not in search results';
    else if (cand.provided && !cand.prescreen) why = (cand.provided_by === 'you' ? "your Contact's LinkedIn" : 'the person named in the posting') + ' does not check out (' + cand.prescreen_note + ')';
    else if (!cand.prescreen) why = 'pick failed pre-screen (' + cand.prescreen_note + ')';
    // B1: a contact the agent found must be shown in the role's market (Hunter people too, in Use Hunter Contacts). Your
    // Contact's LinkedIn and a person the posting itself names (or LinkedIn shows as its poster) are tied to the role, so exempt.
    else if (!cand.provided && !['Remote', 'Other'].includes(p.job_market) && !(cand.markets_hit || []).includes(p.job_market)) why = `contact is not shown in ${p.job_market}`;
    else if (!cand.provided && (teamWhy(cand, ct, p) || regionWhy(cand, ct, p))) why = teamWhy(cand, ct, p) || regionWhy(cand, ct, p);
    else if (!clean(ct.name) || !lc(ct.name).split(/\s+/).filter(w => w.length > 1).every(w => lc(cand.title).includes(w))) why = 'name does not match the result';
    return { ct, cand, why, i };
  });
  // of those that pass: your Contact's LinkedIn or the person named in the posting first, then someone in the role's
  // own function (Config contact_functions, read from their headline), then someone based in the role's market
  // (the company's market for a remote role), then the model's order
  const fnWords = (CFG.contact_functions || {})[p.track] || [];
  const refMarket = p.job_market === 'Remote' ? s.market : p.job_market;
  const inRef = x => !refMarket || refMarket === 'Remote' || ((CFG.markets[refMarket] || {}).aliases || []).some(a => hasWord(lc(x.cand.title + ' ' + x.cand.snippet), a));
  // the headline without the company's name ("Falcon Analytics" says nothing about the person's function)
  const headline = x => [s.company, s.linkedin_name].filter(Boolean).reduce((t, n) => t.split(lc(n)).join(' '), lc(x.cand.title));
  const rankOf = x => (x.cand.provided ? 4 : 0) + (fnWords.some(k => hasWord(headline(x), k)) ? 2 : 0) + (inRef(x) ? 1 : 0);
  const best = checked.filter(x => !x.why).sort((a, b) => rankOf(b) - rankOf(a) || a.i - b.i)[0];
  const ct = best ? best.ct : null, cand = best ? best.cand : null;
  const contactWhy = best ? '' : !picks.length ? 'model found no qualifying contact' : [...new Set(checked.map(x => x.why).filter(Boolean))].join('; ');
  if (contactWhy) {
    const tried = (s.searches_run || []).map(x => `${x.rungs.join('+')}: ${x.results} results, ${x.plausible} plausible${x.error ? ' (error)' : ''}`).join('; ');
    const role = base(p, tier, fit, m, missing, codeNote);
    roles_out.push({ ...role, contact_why: `No contact: ${contactWhy}. Searched ${tried || 'nothing'}.` });
    // score-v22: a role-first Tier B role gets no contact search (no Hunter fallback either); Tier A goes to RF Contact Search first
    if (!(s.role_first && tier !== 'A')) contact_needed.push(role);
    continue;
  }
  contactFound++;
  const parts = clean(ct.name).split(' ');
  const withContact = { ...base(p, tier, fit, m, missing, codeNote),
    contact_name: clean(ct.name), first_name: parts[0], last_name: parts.slice(1).join(' '),
    contact_role: clean(ct.role), contact_rung: cand.provided_by === 'you' ? "hiring_team (your Contact's LinkedIn)" : cand.provided_by === 'posting' ? 'named in the posting' : clean(ct.rung), linkedin_url: cand.link, linkedin_handle: cand.handle, match_reason: clean(ct.evidence),
  };
  roles_out.push(withContact);
  candidates_out.push(withContact);
}
// one active role per company (score-v8): of the roles that passed, the company keeps as many as it has room for:
// score-v16: the better tier first, then track priority (GTM, BA, STRAT, PRODUCT, SALES), then the highest fit; on a tie, a role that uses its own track's master CV (a product analyst uses BA's), then
// the posting order. Your Job Links are always kept. The others go to Holds, naming the kept role's Pipeline ID
// (filled in by Build Run Output), with no draft or Hunter lookup.
const room = Math.max(0, (s.active_limit || 1) - (s.active_rows || []).length);
const borrowed = r => cvMaster(r.track, r.role) !== r.track ? 1 : 0;
const order = roles_out.map((r, i) => ({ r, i })).filter(x => !x.r.pinned)
  .sort((a, b) => (a.r.market === 'Other') - (b.r.market === 'Other') || lastTrack(a.r.track) - lastTrack(b.r.track) || (a.r.tier === b.r.tier ? 0 : a.r.tier === 'A' ? -1 : 1) || trackRank(a.r.track) - trackRank(b.r.track) || b.r.fit_score - a.r.fit_score || toolCount(b.r) - toolCount(a.r) || borrowed(a.r) - borrowed(b.r) || a.i - b.i);
const pinnedKept = roles_out.filter(r => r.pinned);
const kept = new Set([...pinnedKept, ...order.slice(0, Math.max(0, room - pinnedKept.length)).map(x => x.r)]);
const extra = roles_out.filter(r => !kept.has(r));
if (extra.length) {
  const keptLinks = [...kept].map(r => r.job_link);
  const heldBefore = new Set(s.held_links || []);
  for (const r of extra) {
    if (r.tier === 'A') tierA--; else tierB--;
    if (r.contact_name) contactFound--;
    if (heldBefore.has(canonUrl(r.job_link))) continue;
    const h = holdRow(s.company, r.role, 'filter', `${activeReason(s.company, [...(s.active_rows || []).map(a => a.id), ...keptLinks.map(() => '#NEW#')])} This one: Tier ${r.tier}, fit ${r.fit_score}. ${r.job_link}`, s.domain, r.job_link);
    h._active_links = keptLinks;   // Build Run Output puts the kept roles' Pipeline IDs in place of #NEW#
    holds.push(h);
  }
}
const keepOnly = list => list.filter(r => !extra.some(x => x.job_link === r.job_link));
// score-v22: a role-first company with a Tier A role and no contact: one Google contact search next (RF Contact Search)
const rf_need_search = !!s.role_first && keepOnly(roles_out).some(r => r.tier === 'A' && !r.contact_name);
return done({ scored: true, roles_scored, tier_a: tierA, tier_b: tierB, contact_found: contactFound, candidates_out: keepOnly(candidates_out), contact_needed: keepOnly(contact_needed), roles_out: keepOnly(roles_out), held_for_active: extra.length, rf_need_search });
