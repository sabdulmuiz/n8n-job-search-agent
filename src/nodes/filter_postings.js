// FILTER (code, before any LLM call): track keywords, JOB location in my markets or remote,
// dated within freshness_days, and keyword eligibility blockers. Every held posting gets a reason.
// score-v8: senior titles (Config senior_holds) are held before scoring, and so is every matching role at a company
// that already has its active role(s) (one active role per company). A posting already held is not held again.
// score-v11: freshness_days (7) applies on every route (roles held and coming back, retried scores, discovery); only your own
// Job Links skip it. A posting with no reliable posting date is held ("Date unknown: check yourself"). The market comes
// from the posting's location first, even for your Job Links. Years are read however they are worded (yearsIn). A US remote
// role is Remote unless its text asks for US work authorisation, address or residence (held: "Needs US work authorisation").
// sponsor-v1: UK roles go through the UK sponsor check (see below).
//@helpers
const s = $input.first().json;
const holds = [...(s.holds || [])];
const rx = list => list.map(p => new RegExp(p, 'i'));
const RULES = Object.fromEntries(Object.entries(CFG.eligibility_rules).map(([k, v]) => [k, rx(v)]));
// score-v20: Pinpoint and careers sites with no posting date are dated by the day the daily board check first saw them
const firstSeenNote = p => { const d = (String(p.date_source || '').match(/^first seen by the daily board check \((\d{4}-\d\d-\d\d)\)/) || [])[1]; return d ? `Date = first seen by agent (${d}).` : ''; };
const counts = { total: s.postings.length, off_track: 0, excluded_title: 0, off_location: 0, stale: 0, already_researched: 0 };
const keep = [];
const revive = new Set(s.revive_links || []);
const heldBefore = new Set(s.held_links || []);
const active = s.active_rows || [], activeFull = active.length >= (s.active_limit || 1);
const holdOnce = (p, stage, reason, key) => {
  counts[key] = (counts[key] || 0) + 1;
  if (!heldBefore.has(canonUrl(p.url))) holds.push(holdRow(s.company, p.title, stage, reason + ' ' + p.url, s.domain, p.url));
};
for (const p of s.postings) {
  const title = lc(p.title);
  const revived = revive.has(canonUrl(p.url));
  // your Job Links skip the track, title, location and freshness filters (you chose them); blockers still apply
  if (s.pinned_only && !p.pinned && !p.discovered && !revived) { counts.already_researched++; continue; }
  // already in Pipeline: same link, or the same role title at this company (a Job Link you add is only
  // matched on the link: a second opening with the same title is yours to judge)
  const inPipeline = [p.url, p.apply_url].filter(Boolean).some(u => (s.tracked_links || []).includes(canonUrl(u)));
  const sameRole = !p.pinned && (s.tracked_roles || []).includes(normRole(p.title));
  if (inPipeline || sameRole) {
    counts.already_tracked = (counts.already_tracked || 0) + 1;
    if (p.pinned || p.discovered) holds.push(holdRow(s.company, p.title, 'filter', `Already in Pipeline (${inPipeline ? 'same link' : 'same role title'}); not added again. ` + p.url, s.domain, p.url));
    continue;
  }
  // Pinpoint has no posting date: fresh when first seen, never again once its link is in Pipeline or Holds
  if (p.first_seen && !p.pinned && (s.held_links || []).includes(canonUrl(p.url))) { counts.already_held = (counts.already_held || 0) + 1; continue; }
  // senior titles you do not target (senior product, senior or lead account manager): held before scoring
  const senior = !p.pinned ? seniorHold(p.title, s.tracks) : '';
  if (senior) { holdOnce(p, 'filter', senior + '.', 'senior_title'); continue; }
  // score-v18: a consulting company's plain consultant / analyst / associate titles count (Sector); an SDR, BDR, inside sales or
  // sales representative title at a company looked at for SALES is taken here so it gets its "SDR/BDR excluded" Holds row below
  const matched = titleTrack(p.title, s.tracks, s.sector) || (sdrTitle(p.title) && (s.tracks || []).includes('SALES') ? 'SALES' : '');
  const track = matched || (p.pinned ? s.tracks[0] : '');
  if (!track) { counts.off_track++; continue; }
  if (!p.pinned && excludedTitle(title)) { counts.excluded_title++; continue; }   // intern, trainee, graduate programme... (whole words)
  const mi = marketInfo(p.location, p.remote);   // score-v10: a remote role limited outside your markets is Other, with a note
  // score-v11: your Job Link takes the company's market only when the posting shows no location; a location outside your
  // markets (Amman, Jordan) makes it Other, with a note
  let job_market = mi.market;
  if (!job_market && p.pinned) {
    if (clean(p.location)) { job_market = 'Other'; mi.note = `Location ${clean(p.location)}: outside your markets.`; }
    else job_market = s.market || 'Remote';
  }
  if (!job_market && !clean(p.location)) { const tm = textMarket(p.title, p.description); if (tm) { job_market = tm.market; mi.note = `Location from the ${tm.where}: ${tm.market}.`; } }   // 29 Nov 2026
  if (!job_market) {
    if (!clean(p.location)) holds.push(holdRow(s.company, p.title, 'filter', 'Location unknown: the posting gives no job location. ' + p.url, s.domain, p.url));
    else {
      counts.off_location++;
      // score-v23: a role a job source or discovery found is told apart (Holds), not only counted
      if (p.discovered) holdOnce(p, 'filter', `Outside your markets: the posting's location is ${clean(p.location).slice(0, 80)}.`, 'off_location_held');
    }
    continue;
  }
  // score-v23: a careers site shared by several targets (s.group): the posting belongs to the target for its market (the
  // first target in Target Companies order when none has that market); another target's posting is left to it
  if (s.group && !p.pinned) {
    const own = s.group.find(g => g.market === job_market) || [...s.group].sort((a, b) => a.order - b.order)[0];
    if (own && normName(own.company) !== normName(s.company)) {
      counts.sibling = (counts.sibling || 0) + 1;
      if (p.discovered) holdOnce(p, 'filter', `Left to ${own.company}: this careers site is shared and the role is in ${job_market}.`, 'sibling_held');
      continue;
    }
  }
  const dateOk = p.posted_ms != null && (p.date_trusted || (p.date_source.startsWith('google') ? CFG.trust_search_result_dates : CFG.trust_updated_dates));
  if (!dateOk && !p.pinned) {
    holdOnce(p, 'filter', `Date unknown: check yourself (${p.date_source === 'none' ? 'the posting shows no date' : p.date_source}).`, 'date_unknown');
    continue;
  }
  // score-v11: every route counts the age from today (a retried or returning role too); the final check before writing does the same
  const firstFound = (s.retry_links || {})[canonUrl(p.url)];
  const age = dateOk ? Math.max(0, daysAgo(p.posted_ms)) : null;
  if (!p.pinned && age > CFG.freshness_days) {
    counts.stale++;
    if (revived || firstFound || p.discovered) holdOnce(p, 'filter', `Too old (posted ${new Date(p.posted_ms).toISOString().slice(0, 10)}).`, 'too_old');
    continue;
  }
  // score-v16: SDR and BDR titles are held in every market (fresh ones only, so the Holds tab shows what you would have seen)
  if (!p.pinned && sdrTitle(p.title)) { holdOnce(p, 'filter', 'SDR/BDR excluded.', 'sdr_bdr'); continue; }
  // score-v17: a remote role limited to the US, a US state or US places needs US residence: held. So is a Remote or Other
  // role whose text asks for US residence or US work authorisation (a role in US time zones is checked the same way).
  if (mi.us_residence && !p.pinned) { holdOnce(p, 'eligibility', mi.note, 'us_residence'); continue; }
  if (mi.us_residence) mi.note = `${mi.note} Your own Job Link, kept.`;
  const authQuote = (mi.auth_check || ['Remote', 'Other'].includes(job_market)) && !mi.us_residence
    ? workAuthNeeded(p.title + '. ' + p.description, 'US', { noSponsor: !mi.auth_check }) : '';
  if (authQuote && !p.pinned) { holdOnce(p, 'eligibility', `Needs US residence (US work authorisation): "${authQuote}"`, 'us_residence'); continue; }
  if (authQuote) mi.note = `Needs US residence (US work authorisation): "${authQuote}". Your own Job Link, kept.`;
  // 18 Nov 2026: a V.I.E. posting is held in every market (your own Job Link is kept with a note)
  const vieQ = vieQuote(p.title + '. ' + p.description);
  if (vieQ && !p.pinned) { holdOnce(p, 'eligibility', `${CFG.vie_reason || 'V.I.E.: usually EU citizens only'} ("${vieQ}").`, 'vie'); continue; }
  if (vieQ) mi.note = [mi.note, `${CFG.vie_reason || 'V.I.E.: usually EU citizens only'} ("${vieQ}"). Your own Job Link, kept.`].filter(Boolean).join(' ');
  // 20 Nov 2026: residence or a work permit asked for in a market you need a visa for, and an on-site place outside your
  // markets named in the posting's own text (it beats the source's location). Your own Job Link is kept with a note.
  const resQ = residenceNeeded(p.title + '. ' + p.description, job_market);
  if (resQ && !p.pinned) { holdOnce(p, 'eligibility', `Needs ${resQ.country} residence or work permit: "${resQ.quote}"`, 'residence'); continue; }
  if (resQ) mi.note = [mi.note, `Needs ${resQ.country} residence or work permit: "${resQ.quote}". Your own Job Link, kept.`].filter(Boolean).join(' ');
  // 28 Nov 2026: a paid job-assistance or home-based task posting: a "check yourself" hold (your own Job Link kept with a note)
  const tjQ = taskJobQuote(p.title + '. ' + p.description);
  if (tjQ && !p.pinned) { holdOnce(p, 'check yourself', `${(CFG.task_job || {}).reason || 'Check yourself: paid job-assistance or task job'} ("${tjQ}").`, 'task_job'); continue; }
  if (tjQ) mi.note = [mi.note, `${(CFG.task_job || {}).reason || 'Check yourself: paid job-assistance or task job'} ("${tjQ}"). Your own Job Link, kept.`].filter(Boolean).join(' ');
  const onQ = onsiteElsewhere(p.description);
  if (onQ && !p.pinned) { holdOnce(p, 'eligibility', `On-site in ${onQ.place} (the posting's text): outside your markets ("${onQ.quote}").`, 'onsite_elsewhere'); continue; }
  if (onQ) mi.note = [mi.note, `On-site in ${onQ.place} (the posting's text): outside your markets. Your own Job Link, kept.`].filter(Boolean).join(' ');
  // score-v24: security clearance. A UK role that asks for one is held; your own Job Link is kept with a note, and a role in
  // another market keeps a Notes line
  const clrQ = clearanceNeeded(p.title + '. ' + p.description);
  if (clrQ && job_market === 'UK' && !p.pinned) { holdOnce(p, 'eligibility', `Needs UK security clearance: "${clrQ}"`, 'clearance_held'); continue; }
  const clrNote = !clrQ ? '' : job_market === 'UK' ? `Needs UK security clearance: "${clrQ}". Your own Job Link, kept.` : `Mentions security clearance: "${clrQ}". Check it is open to you.`;
  // C3: a recruitment agency's posting: held in the UK (the employer, and so its sponsor licence, is unknown); elsewhere it
  // is scored and Score Gates keeps it at Tier B at most. At a consulting target, a plain Manager title with no years is held.
  const agW = agencyWhy(s.company, p.title, p.description);
  if (agW && job_market === 'UK' && !p.pinned) { holdOnce(p, 'filter', `Recruitment agency: employer unknown (${agW}).`, 'agency'); continue; }
  const cmW = !p.pinned ? consultingManager(p.title, s.sector, p.description) : '';
  if (cmW) { holdOnce(p, 'filter', cmW, 'consulting_manager'); continue; }
  // sponsor-v1: a UK role (sponsor_check.markets). A posting that says it cannot sponsor is held; so is a role at a company
  // that is not a licensed Skilled Worker sponsor (No), or whose register name you have not confirmed yet (Check).
  // A posting that asks for the right to work in the UK is kept, with a note (right_to_work_note).
  const SPC = CFG.sponsor_check || {};
  const spMarket = !!SPC.enabled && (SPC.markets || ['UK']).includes(job_market);
  if (spMarket) {
    const txt = p.title + '. ' + (p.description || '');
    const noSp = (SPC.no_sponsorship_patterns || []).map(x => txt.match(new RegExp(x, 'i'))).find(Boolean);
    if (noSp) { holdOnce(p, 'eligibility', `UK: no sponsorship ("${clean(noSp[0]).slice(0, 80)}").`, 'uk_no_sponsorship'); continue; }
    const sp = s.sponsor;
    if (!sp || sp.status === 'No') { holdOnce(p, 'sponsor', `UK: not a licensed sponsor (${sp ? sp.why : 'the sponsor check did not run'}).`, 'uk_not_sponsor'); continue; }
    if (sp.status !== 'Yes') { holdOnce(p, 'sponsor', `UK: sponsor unclear, confirm (${sp.why}).`, 'uk_sponsor_unclear'); continue; }
    if ((SPC.right_to_work_patterns || []).some(x => new RegExp(x, 'i').test(txt))) mi.note = [mi.note, SPC.right_to_work_note].filter(Boolean).join(' ');
  }
  // score-v42: Netherlands employer not an IND recognised sponsor; Irish salary under the Critical Skills minimum (before scoring)
  if (job_market === ((CFG.nl_sponsor || {}).market || 'Netherlands') && (CFG.nl_sponsor || {}).enabled && s.nl_sponsor && s.nl_sponsor.status === 'No' && !p.pinned) { holdOnce(p, 'sponsor', `NL: employer not an IND recognised sponsor (${s.nl_sponsor.why}).`, 'nl_not_sponsor'); continue; }
  if (job_market === 'Ireland' && (CFG.fit_adjust || {}).enabled) {
    const ieAdj = fitAdjust({ title: '', text: '', market: 'Ireland', salary: payFmt(p.salary || salaryOf(p.description), 'Ireland', p.title + '. ' + String(p.description || '')).text });
    if (ieAdj.hold && !p.pinned) { holdOnce(p, 'eligibility', ieAdj.hold + '.', 'ie_salary_floor'); continue; }
  }
  // job page behind a bot check: only Google's snippet is known, so it is held for you and never scored
  if (p.bot_check) {
    counts.bot_check = (counts.bot_check || 0) + 1;
    holds.push(holdRow(s.company, p.title, 'check yourself', 'job page blocked by a bot check, open it in your browser', s.domain, p.url));
    continue;
  }
  // eligibility blockers (keyword rules)
  const text = (p.title + '. ' + p.description);
  const flags = [];
  for (const [rule, list] of Object.entries(RULES)) {
    if (rule === 'no_sponsorship' && (spMarket || !(CFG.markets[job_market] || {}).needs_sponsorship)) continue;   // UK: the sponsor check above
    const hit = list.map(r => text.match(r)).find(Boolean);
    if (hit) flags.push(`${rule}: "${clean(hit[0]).slice(0, 80)}"`);
  }
  // a language you don't speak: required = held, naming it; preferred = kept with a note (score-v6)
  const lang = languageCheck(text);
  for (const r of lang.required) flags.push(`language: ${r.language} required ("${r.quote}")`);
  const yrs = yearsIn(text);
  if (yrs.n > CFG.max_years_required) flags.push(`years_required: ${yrs.n}+ (max ${CFG.max_years_required}) ("${yrs.quote}")`);
  else { const rq = yearsRangeSenior(p.title, text); if (rq) flags.push(yearsRangeReason(rq)); }   // 21 Nov 2026: a range on a senior title
  if (flags.length) { holds.push(holdRow(s.company, p.title, 'eligibility', 'Keyword blocker: ' + flags.join('; ') + ' ' + p.url, s.domain, p.url)); continue; }
  // a role the agent found where only Google's snippet could be read: held for you to open, never scored
  // (your own Job Links are scored: you have read the page)
  if (p.snippet_only && !p.pinned) {
    counts.snippet_only = (counts.snippet_only || 0) + 1;
    holds.push(holdRow(s.company, p.title, 'check yourself', "only Google's snippet could be read (no full description), open it in your browser", s.domain, p.url));
    continue;
  }
  // the company already has its active role(s): this one waits in Holds (no score, draft or Hunter lookup)
  if (activeFull && !p.pinned) { holdOnce(p, 'filter', activeReason(s.company, active.map(a => a.id)), 'another_active'); continue; }
  const isNew = age != null && age * 24 <= (CFG.new_posting_hours || 24);
  keep.push({ ...p, track, job_market, market_rank: rankOfMarket(job_market), location_note: [isNew ? 'New (24h).' : '', mi.note || p.location_note || '', clrNote, firstSeenNote(p)].filter(Boolean).join(' '), is_new: isNew, retried: !!firstFound, job_region: mi.label || '',
    lang_pref: lang.preferred.map(x => x.language), lang_note: langNote(lang.preferred.map(x => x.language)),
    age_days: age == null ? 999 : Math.round(age * 10) / 10,
    posted_date: dateOk ? new Date(p.posted_ms).toISOString().slice(0, 10) : 'unknown',
    date_source: dateOk ? p.date_source : (p.date_source === 'none' ? 'none (your Job Link, date not shown)' : p.date_source + ' (not a posting date; your Job Link)'),
    found_via: p.found_via || 'job board scan' });
}
// your Job Links first, then track priority (score-v16: GTM, BA, STRAT, PRODUCT, SALES), then the newest (by day, score-v11),
// then market; Job Links do not count against max_postings_per_company
keep.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || trackRank(a.track) - trackRank(b.track) || Math.floor(a.age_days) - Math.floor(b.age_days) || a.market_rank - b.market_rank || a.age_days - b.age_days);
const pinnedKeep = keep.filter(p => p.pinned), scanKeep = keep.filter(p => !p.pinned);
let surviving = [...pinnedKeep, ...scanKeep.slice(0, CFG.caps.max_postings_per_company)];
scanKeep.slice(CFG.caps.max_postings_per_company).forEach(p =>
  holds.push(holdRow(s.company, p.title, 'filter', `Over max_postings_per_company (${CFG.caps.max_postings_per_company}); not scored this run. ` + p.url, s.domain, p.url)));
// score-v25: Groq's daily budget. Past stop_scoring_at, this company is not scored (and its contact is not searched): its
// roles wait in Holds and come back next run (the company stays due). Drafts for roles already scored still run.
const GB = groqBudget();
let model_limited = false;
if (surviving.length && GB.over) {
  for (const p of surviving) holds.push(holdRow(s.company, p.title, 'scoring', `Not scored today: model limit (Groq tokens today ${fmtN(GB.day)}; scoring stops at ${fmtN(GB.stop)}, drafts still run). Retried next run. ` + p.url, s.domain, p.url));
  surviving = []; model_limited = true;
}
// 2 Dec 2026 (C1): the budget guard. A company (not your own Job Links, not a role the board check flagged) is not scored once the
// day's Groq tokens reach stop_scoring_at minus company_reserve: that keeps room for pick re-scoring. Its roles wait like
// model-limit roles (the company stays due) and the Runs row counts it in deferred_by_budget.
let budget_deferred = false;
const reserve = Number(((CFG.llm || {}).daily_budget || {}).company_reserve || 0);
if (surviving.length && !model_limited && reserve > 0 && GB.day >= GB.stop - reserve && !surviving.some(p => p.pinned)) {
  for (const p of surviving) holds.push(holdRow(s.company, p.title, 'scoring', `Not scored today: model limit (budget guard: Groq tokens today ${fmtN(GB.day)}; new companies stop at ${fmtN(GB.stop - reserve)} to keep room for pick re-scoring). Retried next run. ` + p.url, s.domain, p.url));
  surviving = []; model_limited = true; budget_deferred = true;
}
// 2 Dec 2026 (C3): a top-up company is left for the next run (no holds, it stays due) once the run has gone past the top-up window
let topup_cut = false;
if (s.topup) { const TU = CFG.topup || {}, big = appsTarget() >= 20;
  const until = CFG.started_ms + (Number(TU.normal_minutes || 50) + Number(big ? TU.minutes_big || 45 : TU.minutes || 30)) * 60000;
  if (Date.now() > until) { surviving = []; topup_cut = true; } }
if (!surviving.length && !holds.length && !topup_cut) {
  const why = counts.total
    ? `No fresh matching role: ${counts.total} postings checked (${counts.off_track} off-track, ${counts.excluded_title} excluded titles, ${counts.off_location} outside my markets, ${counts.stale} older than ${CFG.freshness_days} days${counts.senior_title ? ', ' + counts.senior_title + ' senior titles' : ''}${counts.another_active ? ', ' + counts.another_active + ' waiting while another role is active' : ''}${counts.already_tracked ? ', ' + counts.already_tracked + ' already in Pipeline' : ''}${counts.already_held ? ', ' + counts.already_held + ' already in Holds' : ''}${counts.sibling ? ', ' + counts.sibling + ' left to the target for their market' : ''}).`
    : `No open roles found (${(s.ats_notes || []).join('; ') || 'no sources'}${s.need_serper ? '; search fallback used' : ''}).`;
  holds.push(holdRow(s.company, '', 'filter', why, s.domain));
}
// the contact search targets the best surviving posting's market and track
// (postings can sit in different markets and tracks; the contact search covers all of them)
const lead = surviving[0] || {};
const contact_markets = [...new Set(surviving.map(p => p.job_market))];
const contact_tracks = [...new Set(surviving.map(p => p.track))];
// people named in the surviving postings: searched and checked like a Contact's LinkedIn
const posting_handles = [...new Set(surviving.flatMap(p => (p.named || {}).handles || []))].slice(0, 3);
// the "job poster" from a LinkedIn job page (used even if Google has not indexed their profile)
const posting_posters = surviving.filter(p => p.poster && p.poster.handle).map(p => ({ ...p.poster, job_id: p.job_id }));
const posting_names = [];
for (const p of surviving) for (const n of ((p.named || {}).names || [])) if (!posting_names.some(x => x.name === n)) posting_names.push({ name: n, job_id: p.job_id });
// what discovery's new Target Companies rows need (score-v10): each discovered posting's own market and track, and the
// company's "about" text (the first description) for its Sector
const disc_seen = s.postings.filter(p => p.discovered).map(p => ({ title: p.title, location: p.location, market: marketInfo(p.location, p.remote).market,
  track: titleTrack(p.title, Object.keys(CFG.tracks)), excluded: !!excludedTitle(lc(p.title)) || !!seniorHold(p.title, Object.keys(CFG.tracks)) }));
const about_text = String((s.postings.find(p => clean(p.description)) || {}).description || '').slice(0, 2500);
return [{ json: { ...s, postings: surviving, filter_counts: counts, holds, disc_seen, about_text, has_roles: surviving.length > 0, model_limited, budget_deferred, topup_cut,
  contact_market: lead.job_market || s.market, contact_markets: contact_markets.length ? contact_markets : [s.market],
  contact_track: lead.track || s.tracks[0], contact_tracks: contact_tracks.length ? contact_tracks : [s.tracks[0]],
  posting_handles, posting_posters, posting_names: posting_names.slice(0, 3) } }];
