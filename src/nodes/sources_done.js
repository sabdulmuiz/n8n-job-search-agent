// SOURCES, step 4 (Batch C, score-v21): the roles the sources found, ready for Intake (the same shape as discovery's).
// A role no one could read keeps its alert email's details for now (Role Details asks Apify's details actor for the ones chosen
// for scoring; Notes say "details from alert email" if that fails too). Roles not scored on an earlier run come back from
// sources_state.json while within freshness_days (score-v22). A role already in Pipeline is dropped (job ID, link, or company + title + market); when it is
// on LinkedIn and its row has no LinkedIn Job Link yet, the link is added to that row. Health: a source that normally finds
// roles and found none health.zero_runs runs in a row is "source broken". Counters for the Runs row and sources_state.json.
//@helpers
//@sources
const P = $('Plan Sources').first().json.plan || {};
const S = $('LinkedIn Pages').first().json || {};
const state = JSON.parse(JSON.stringify(P.state || {}));
const merged = S.merged || [];
const stats = S.stats || {};
const holds = [];
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

// ---- descriptions: how many roles have their full text (a page, Apify or JSearch) before Intake ----
const descCount = { full: merged.filter(m => m.description.length >= 300).length, total: merged.length };
// ---- roles nobody could read yet: the alert email's details for now (Role Details asks Apify for the ones chosen for scoring) ----
for (const m of merged) {
  if (m.description.length >= 300) continue;
  if (m.alert) { m.alert_only = true; m.description = clean([`${m.title} at ${m.company}`, m.location, m.salary].filter(Boolean).join('. ')); }
}
// after reading, a place outside your markets or a title the rules drop is dropped now
const usable = [];
for (const m of merged) {
  const why = srcDrop(m);
  if (why) { bump(stats.dropped || (stats.dropped = {}), why + ' (after reading)'); continue; }
  if (!m.description) { bump(stats.dropped || (stats.dropped = {}), 'nothing readable'); continue; }
  usable.push(m);
}

// ---- already in Pipeline? (job ID or link, then company + title + market) ----
const pipe = readRows('Read Pipeline').map(r => ({ id: cellOf(r, 'ID'), company: cellOf(r, 'Company'), role: cellOf(r, 'Role'), market: cellOf(r, 'Market'),
  links: [cellOf(r, 'Job Link'), cellOf(r, 'Apply Link'), cellOf(r, 'LinkedIn URL')].filter(Boolean), job_id: lc(cellOf(r, 'Job ID')), li_url: cellOf(r, 'LinkedIn URL') }));
const pipeKey = new Map(), pipeFuzzy = new Map();
for (const r of pipe) {
  for (const u of r.links) { pipeKey.set(srcJobKey(u), r); pipeKey.set(canonUrl(u), r); }
  if (r.job_id) pipeKey.set(r.job_id, r);
  pipeFuzzy.set([normName(r.company), srcNorm(r.role), lc(r.market)].join('|'), r);
}
const li_links = [];
const fresh = [];
let inPipeline = 0;
for (const m of usable) {
  const r = m.links.map(u => pipeKey.get(srcJobKey(u)) || pipeKey.get(canonUrl(u))).find(Boolean) || pipeFuzzy.get([normName(m.company), srcNorm(m.title), lc(m.market)].join('|'));
  if (!r) { fresh.push(m); continue; }
  inPipeline++;
  if (m.li_link && !r.li_url && !r.links.some(u => /linkedin\.com/i.test(u)) && !li_links.some(x => String(x.id) === String(r.id))) li_links.push({ id: r.id, li_link: m.li_link, company: r.company, role: r.role });
}
// ---- newest first, capped; the shape Intake and Parse Jobs read (discovery's, plus the text, date and LinkedIn link) ----
fresh.sort((a, b) => (b.date_ms || 0) - (a.date_ms || 0));
const cap = SRC.max_postings || 80;
const toDisc = m => ({
  company: m.company, company_from: 'source', model_company: m.company, title: m.title, location: m.location, link: cleanLink(m.link), snippet: m.description.slice(0, 400),
  date_ms: m.date_ms, market: m.market, market_note: m.market_note || '', auth_check: m.auth_check || '', search_market: m.market, board: m.found_by[0],
  from_source: true, description: m.description, date_source: m.date_source, date_trusted: !!m.date_trusted, found_by: m.found_by.join(', '),
  li_link: m.li_link ? cleanLink(m.li_link) : '', poster: m.poster || null, salary: clean(fixText(m.salary || '')), alert_only: !!m.alert_only, reposted: !!m.reposted });
const discovered = fresh.slice(0, cap).map(toDisc);
// C3: the roles past max_postings are not dropped: they join the waiting list (sources_state.json, live runs) with the day
// they were found, and come back on later runs while within freshness_days, like roles not scored today
const overflow = fresh.slice(cap).map(m => { const d = toDisc(m); return { ...d, description: String(d.description || '').slice(0, 4000), waiting_since: CFG.today, overflow: true }; });
// score-v22: roles an earlier run did not score ("Not scored today", kept in sources_state.json) come back while within
// freshness_days and not in Pipeline; a role found again today keeps today's copy
const seenKeys = new Set(discovered.flatMap(d => [canonUrl(d.link), d.li_link ? canonUrl(d.li_link) : ''].filter(Boolean)));
let waitingBack = 0;
for (const w of state.waiting || []) {
  if (!w || !w.link || seenKeys.has(canonUrl(w.link)) || (w.li_link && seenKeys.has(canonUrl(w.li_link)))) continue;
  // within freshness_days of its first-published date, or (no date shown) of the day it was found
  const since = w.date_ms != null ? w.date_ms : Date.parse((w.waiting_since || '') + 'T00:00:00Z');
  if (!Number.isFinite(since) || (CFG.started_ms - since) / 864e5 > CFG.freshness_days) continue;
  if ([w.link, w.li_link].filter(Boolean).some(u => pipeKey.get(srcJobKey(u)) || pipeKey.get(canonUrl(u)))) continue;
  seenKeys.add(canonUrl(w.link)); discovered.push({ ...w, waiting_since: w.waiting_since || '' }); waitingBack++;
}
if (fresh.length > cap) holds.push(holdRow('(sources)', '', 'intake', `Sources found ${fresh.length} new roles; the ${fresh.length - cap} oldest wait for a later run (max_postings ${cap}; kept in the waiting list while within ${CFG.freshness_days} days): ` +
  fresh.slice(cap, cap + 10).map(m => `${m.company} (${m.title}, ${m.link})`).join('; ') + '.', ''));

// ---- per-source counts, health, Apify spend, JSearch requests ----
const LIs = S.li || {};
const count = { li_alert: 0, indeed_alert: 0, gulftalent_alert: 0, naukrigulf_alert: 0, bayt_alert: 0, apify_li: 0, apify_indeed: 0, jsearch: 0, li_search: 0 };
for (const m of merged) for (const s of m.sources) if (s in count) count[s]++;
const H = SRC.health || {};
const health = state.health || {};
const broken = [];
const track = (name, n, ran) => {
  if (!ran) return;
  const h = health[name] || { zero: 0, recent: [] };
  h.recent = [...(h.recent || []), n].slice(-7);
  h.zero = n === 0 ? (h.zero || 0) + 1 : 0;
  if (n > 0) h.last = CFG.today;
  health[name] = h;
  // score-v30: a weekly source (health.weekly, e.g. Naukrigulf alerts) is broken only after weekly_days with no roles
  const weekly = (H.weekly || []).some(w => lc(w) === lc(name));
  const quietDays = h.last ? (Date.parse(CFG.today + 'T00:00:00Z') - Date.parse(h.last + 'T00:00:00Z')) / 864e5 : Infinity;
  if (weekly ? (h.zero >= (H.zero_runs || 2) && quietDays > (H.weekly_days || 8) && (h.last || h.zero >= (H.weekly_days || 8))) : (h.zero >= (H.zero_runs || 2) && Math.max(...h.recent) >= (H.busy_min || 3))) broken.push(name);
};
const ec = S.emailCount || {};
for (const [k, v] of Object.entries(ec)) track(`${k} alerts`, v == null ? 0 : v, true);
const AR = S.apifyRuns || [];
const liRuns = AR.filter(r => r.kind === 'li' || r.kind === 'li_fallback');
if (liRuns.length) track('Apify LinkedIn', liRuns.reduce((n, r) => n + r.n, 0), true);
const st = state.apify || {};
if (liRuns.length) st.li_fail = liRuns.every(r => !r.ok || !r.n) ? (st.li_fail || 0) + 1 : 0;
st.indeed_zero = st.indeed_zero || {};
for (const r of AR.filter(r => r.kind === 'indeed')) {
  track(`Apify Indeed ${r.market}`, r.n, true);
  st.indeed_zero[r.market] = r.ok && r.n > 0 ? 0 : (st.indeed_zero[r.market] || 0) + 1;
}
const fb = AR.filter(r => r.kind === 'indeed_fallback');
if (fb.length) { st.indeed_fb_day = { date: CFG.today, n: ((st.indeed_fb_day || {}).date === CFG.today ? st.indeed_fb_day.n : 0) + fb.length * 5 }; st.indeed_fb_q = Number(st.indeed_fb_q || 0) + 1; }
if (P.indeed_rot_next != null && AR.some(r => r.kind === 'indeed')) st.indeed_rot = P.indeed_rot_next;
// score-v31: the company search's own spend this Apify cycle (jobs returned x the actor's price), kept apart from LinkedIn search
for (const r of AR.filter(r => r.kind === 'li_company' && r.ok)) {
  const cyc = P.apify_cycle || '', prev = (st.company_usd || {}).cycle === cyc ? Number(st.company_usd.usd || 0) : 0;
  st.company_usd = { cycle: cyc, usd: Math.round((prev + r.n * (((SRC.apify || {}).linkedin || {}).est_usd_per_job || 0.0003)) * 10000) / 10000 };
}
state.apify = st;
const JR = S.jsRuns || [];
if (JR.length) track('JSearch', JR.reduce((n, r) => n + r.n, 0), true);
if (LIs.search) track('LinkedIn search', LIs.found || 0, true);
state.health = health;
// JSearch counter: what this run used, or what RapidAPI says is left (whichever is more)
const J = SRC.jsearch || {};
const js = state.jsearch || {};
const cyc = P.jsearch_cycle;
let used = (js.cycle === cyc ? Number(js.count || 0) : 0) + JR.length;
if (S.jsRemaining != null) used = Math.max(used, 200 - S.jsRemaining);
state.jsearch = { cycle: cyc, count: used, rot: Number(js.rot || 0) + (JR.length ? 1 : 0), day: { date: CFG.today, n: ((js.day || {}).date === CFG.today ? js.day.n : 0) + JR.length } };
// LinkedIn's day
const lt = (P.li || {}).used || { date: CFG.today, search: 0, job: 0, stopped: '' };
state.li = { date: CFG.today, search: lt.search + (LIs.search || 0), job: lt.job + (LIs.job || 0), stopped: lt.stopped || LIs.stopped || '' };
// 28 Nov 2026: the days LinkedIn blocked its first request (kept 7 days), for the back-off in Plan Sources
{ const fb = (state.li_first_blocks || []).filter(d => (CFG.started_ms - Date.parse(d + 'T00:00:00Z')) / 864e5 <= 7);
  if (LIs.first_blocked && !fb.includes(CFG.today)) fb.push(CFG.today);
  state.li_first_blocks = fb; }
if (LIs.last_ms) state.li_last_ms = LIs.last_ms;   // 21 Nov 2026: the spacing rule (sources.linkedin.min_gap_min)
// score-v30: the open check's last check date per Pipeline ID (oldest check first next time); kept 30 days
{ const oc = {}; for (const [id, d] of Object.entries(state.open_checked || {})) if ((CFG.started_ms - Date.parse(d + 'T00:00:00Z')) / 864e5 <= 30) oc[id] = d;
  Object.assign(oc, (S.open_check || {}).checked_ids || {}); state.open_checked = oc; }
// emails used (live runs only: a dry run reads them again next time)
if (!CFG.dry_run) {
  const keep = {};
  for (const [id, d] of Object.entries(state.emails || {})) if ((CFG.started_ms - Date.parse(d + 'T00:00:00Z')) / 864e5 <= 14) keep[id] = d;
  for (const id of S.emailIds || []) keep[id] = CFG.today;
  state.emails = keep;
}
const apifyRunUsd = AR.reduce((n, r) => n + (((P.apify || []).find(a => a.label === r.label) || {}).est_usd || 0), 0);   // the details actor runs later (Role Details)
const apifyMonth = P.apify_month != null ? Math.round((P.apify_month + apifyRunUsd) * 100) / 100 : null;
const indeedFallback = fb.map(r => r.market).join(', ');
const brokenNames = broken.map(b => 'source broken: ' + b);
const summary = [
  `Sources: ${discovered.length} new roles passed on (${inPipeline} already in Pipeline, ${stats.duplicates || 0} duplicates merged).`,
  `Found: ${Object.entries(count).filter(([, v]) => v).map(([k, v]) => `${SRC_LABELS[k]} ${v}`).join(', ') || 'none'}.`,
  `Emails ${stats.emails_new || 0} new of ${stats.emails || 0}${stats.alert_activations ? ` (${stats.alert_activations} "alert is now active" emails skipped)` : ''}.`,
  stats.indeed_country ? `Indeed alert roles by country: ${Object.entries(stats.indeed_country).map(([k, v]) => `${k} ${v}`).join(', ')}.` : '',
  `LinkedIn pages: ${LIs.search || 0} searches, ${LIs.job || 0} job pages${LIs.first_at ? ', first request ' + new Date(Date.parse(LIs.first_at) + 5 * 3600e3).toISOString().slice(11, 16) + ' PKT' : ''}${LIs.stopped ? ', stopped: ' + LIs.stopped : ''}${LIs.spaced ? ', ' + LIs.spaced : ''}${LIs.search_skipped ? ', ' + LIs.search_skipped : ''}${LIs.first_blocked ? ', blocked on its first request' : ''}.`,
  `Full descriptions: ${descCount.full} of ${descCount.total} roles before Apify details.${waitingBack ? ` ${waitingBack} roles not scored on an earlier run came back.` : ''}`,
  apifyMonth != null ? `Apify this month about $${apifyMonth.toFixed(2)} of $${(SRC.apify || {}).stop_usd} (stop).` : 'Apify usage not read.',
  `JSearch ${used} of ${J.month_cap} this month.`,
  ...AR.filter(r => r.kind === 'li_company' && r.ok).map(r => `Apify company search: ${r.n} roles returned, ${r.kept || 0} at the targets searched (${(P.company_search || {}).targets || 0} targets, ${(P.company_search || {}).extra || 0} of them not Google only but their careers check failed${(P.company_search || {}).left_out ? `, ${P.company_search.left_out} left out over max_names` : ''}; this cycle $${Number((st.company_usd || {}).usd || 0).toFixed(2)} of $${((SRC.apify || {}).budgets || {}).company_search || 0}).`),
  ...(P.notes || []), ...(stats.pages_blocked || []).length ? [`Blocked (not retried): ${[...new Set(stats.pages_blocked)].join(', ')}.`] : [],
  ...AR.filter(r => !r.ok).map(r => `Apify ${r.label}: ${r.error}.`), ...JR.filter(r => !r.ok).map(r => `JSearch ${r.market}: ${r.error}.`),
  ...(stats.errors || []).slice(0, 5), ...brokenNames.map(b => b + '.')
].filter(Boolean).join(' ');
holds.push(holdRow('(sources)', '', 'intake', summary, ''));
const runStats = {
  src_li_alert: count.li_alert, src_indeed_alert: count.indeed_alert, src_gulftalent_alert: count.gulftalent_alert, src_naukrigulf_alert: count.naukrigulf_alert, src_bayt_alert: count.bayt_alert,
  src_apify_li: count.apify_li, src_apify_indeed: count.apify_indeed, src_jsearch: count.jsearch, src_li_search: count.li_search,
  src_new_roles: discovered.length, src_duplicates: (stats.duplicates || 0) + inPipeline, li_pages: (LIs.search || 0) + (LIs.job || 0),
  apify_usd_month: apifyMonth == null ? '' : apifyMonth, jsearch_month: used, sources_broken: broken.join(', '), indeed_fallback: indeedFallback
};
return [{ json: { discovered, overflow, holds, li_links, stats: { ...stats, li: LIs, count, in_pipeline: inPipeline, desc: descCount, waiting_back: waitingBack, overflow: overflow.length }, run: runStats, state, apify_month: apifyMonth } }];
