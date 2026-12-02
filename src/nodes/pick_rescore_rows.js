// 27 Nov 2026 (fix item 4): Pick candidates with no job text. A Shortlisted Tier A row that the daily picks would take, but whose
// text the agent never had (Pick Texts Known), has its posting read here: the first Job Link or Apply Link that is not LinkedIn,
// through careersGet (one request, honest User-Agent; a block or sign-in page is never worked around). The text checks of Filter
// Postings run first (language, years, residence, on-site place, US authorisation, V.I.E., UK clearance); a role that passes is
// scored again from its text (Build Rescore Prompt, the Score step's model, Rescore Gates = Score & Gates' own code). At most
// daily_picks.rescore.max rows a run, and only while Groq is under stop_scoring_at. A row that failed in the last retry_days is
// not read again. Rows with nothing to score pass through as { pick_rescore } so Rescore Done can report them.
//@helpers
//@careers
const DP = CFG.daily_picks || {}, R = DP.rescore || {};
const PTK = (() => { try { return $('Pick Texts Known').first().json; } catch (e) { return { ok: false, lens: {}, fails: {} }; } })();
const none = extra => [{ json: { rescore: false, ...extra } }];
if (!DP.enabled || !R.enabled || !PTK.ok || backlogRun()) return none({ why: !PTK.ok ? 'no pick_texts.json' : 'off' });
const minC = Number(DP.jd_min_chars || 600), today = xlDate(CFG.today);
const dayOf = v => { const ms = toMs(v); return Number.isFinite(ms) ? Math.floor((ms - XL_EPOCH) / 86400000) : 0; };
const targets = new Map(readRows('Read Target Companies').map(t => [normName(cellOf(t, 'Company')), t]));
const failedRecently = id => { const d = (PTK.fails || {})['id:' + id]; return d && Date.parse(CFG.today + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z') < Number(R.retry_days || 3) * 86400000; };
const rows = [];
for (const r of readRows('Read Pipeline')) {
  const id = String(cellOf(r, 'ID')), link = cellOf(r, 'Job Link'), t = targets.get(normName(cellOf(r, 'Company'))) || {};
  const has = (PTK.lens['id:' + id] || 0) >= minC || (!!link && (PTK.lens['link:' + canonUrl(link)] || 0) >= minC);
  const row = { id, company: cellOf(r, 'Company'), role: cellOf(r, 'Role'), track: cellOf(r, 'Track'), market: cellOf(r, 'Market'), tier: cellOf(r, 'Tier'),
    fit: Number(cellOf(r, 'Fit Score')), posted: dayOf(cellOf(r, 'Posted Date')), added: dayOf(cellOf(r, 'Date Added')), status: cellOf(r, 'Status'),
    applied: cellOf(r, 'Applied Date'), salary: cellOf(r, 'Salary (as listed)'), notes: cellOf(r, 'Notes'), sponsor: cellOf(t, 'Hires Expats / Sponsors?'), has_text: has, link, apply: cellOf(r, 'Apply Link'),
    sector: cellOf(t, 'Sector'), tracks: tracksForFit(cellOf(t, 'Track Fit', 'Track')), domain: cellOf(t, 'Website Domain') };
  if (fitSetByMe(cellOf(r, 'Notes'))) continue;   // B4: Muiz set this row's fit himself
  if (!inFocus(row.market)) continue;   // 2 Dec 2026 (Part B): a focused run re-scores that market's candidates only
  if (!has && pickWhy(row, today, DP.fill_min_fit) === 'no job text' && !failedRecently(id)) rows.push(row);
}
rows.sort(pickOrder);
if (!rows.length) return none({ why: 'no candidate without text' });
const GB = groqBudget();
if (GB.over) return none({ why: `Groq past ${fmtN(GB.stop)} today`, waiting: rows.length });
const get = careersGet(o => this.helpers.httpRequest(o));
const out = [], max = Number(R.max || 4);
for (const r of rows.slice(0, max)) {
  const pr = { id: r.id, company: r.company, role: r.role, fit_old: r.fit, tier_old: r.tier, link: r.link };
  const url = [r.link, r.apply].map(clean).find(u => /^https?:\/\//i.test(u) && !/linkedin\.com/i.test(u));
  if (!url) { out.push({ json: { rescore: false, pick_rescore: { ...pr, ok: false, stage: 'fetch', why: 'only a LinkedIn link (not read)' } } }); continue; }
  let text = '', p = { platform: 'page', title: '' };
  try {
    const html = String(await get(url, { text: true }));
    const jp = csJsonLd(html);
    if (jp) { csFromLd(jp, p); text = String(p.description || ''); }
    if (text.length < minC) text = visibleText(html).slice(0, 20000);
  } catch (e) { out.push({ json: { rescore: false, pick_rescore: { ...pr, ok: false, stage: 'fetch', why: clean(String(e.message || e).replace(CS_BLOCKED, '')).slice(0, 90) } } }); continue; }
  if (text.length < minC) { out.push({ json: { rescore: false, pick_rescore: { ...pr, ok: false, stage: 'fetch', why: `page text too short (${text.length} characters)` } } }); continue; }
  const full = `${r.role}. ${text}`;
  const lang = languageCheck(text).required[0], yrs = yearsIn(text), rq = yearsRangeSenior(r.role, text), res = residenceNeeded(full, r.market),
    on = onsiteElsewhere(text), vie = vieQuote(full), tj = taskJobQuote(full), clr = r.market === 'UK' ? clearanceNeeded(full) : '',
    auth = ['Remote', 'Other'].includes(r.market) ? workAuthNeeded(full, 'US', { noSponsor: true }) : '';
  const block = lang ? `language: ${lang.language} required ("${lang.quote}")`
    : yrs.n > CFG.max_years_required ? `years_required: ${yrs.n}+ (max ${CFG.max_years_required}) ("${yrs.quote}")`
    : rq ? yearsRangeReason(rq) : res ? `Needs ${res.country} residence or work permit: "${res.quote}"`
    : on ? `On-site in ${on.place} (the posting's text): outside your markets` : vie ? `V.I.E.: "${vie}"` : tj ? `${(CFG.task_job || {}).reason || 'Check yourself: task job'} ("${tj}")`
    : clr ? `Needs UK security clearance: "${clr}"` : auth ? `Needs US residence (US work authorisation): "${auth}"` : '';
  if (block) { out.push({ json: { rescore: false, pick_rescore: { ...pr, ok: false, stage: 'text check', why: block, jd: text.slice(0, Number(DP.jd_chars || 20000)) } } }); continue; }
  const job_id = 'pick:' + r.id;
  out.push({ json: { rescore: true, pick_rescore: { ...pr, jd: text.slice(0, Number(DP.jd_chars || 20000)) },
    company: r.company, linkedin_name: r.company, domain: r.domain || '', startup: false, sector: r.sector, tracks: r.tracks, market: r.market,
    active_limit: 99, active_rows: [], candidates: [], holds: [], held_links: [], stats: { llm_calls: 0 },
    postings: [{ job_id, title: r.role, location: r.market, job_market: r.market, posted_date: r.posted ? xlToIso(r.posted) : '', date_source: 'Pipeline row',
      description: text, track: r.track, url: r.link, apply_url: r.apply || r.link, pinned: false }] } });
}
return out.length ? out : none({ why: 'nothing read' });
