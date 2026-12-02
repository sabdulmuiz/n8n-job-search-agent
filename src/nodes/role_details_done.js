// ROLE DETAILS, step 2 (score-v22): puts Apify's job details into the chosen roles (text, date, place, job poster) and passes
// Intake's companies on unchanged otherwise. A role still without text keeps its alert email's details ("Details from alert
// email" in Notes). The first item's _intake gets a "(role-first)" line on descriptions and the details actor's cost.
//@helpers
//@sources
const items = $('Intake').all().map(i => JSON.parse(JSON.stringify(i.json || {})));
const R = $('Role Details').first().json || {};
const info = { ...(R.info || {}) };
let det = [], detOk = null;
if (R.url) {
  try {
    const j = $('Apify Details').first().json || {};
    const body = j.body !== undefined ? j.body : j;
    detOk = !j.error && (!j.statusCode || j.statusCode < 300) && Array.isArray(body);
    det = detOk ? body : [];
    if (!detOk) info.error = clean(JSON.stringify((body || {}).error || j.error || j.statusCode || 'no answer')).slice(0, 120);
  } catch (e) { detOk = false; info.error = 'no answer'; }
}
const chosen = items.filter(c => !c.sentinel && !c.rf_reserve).flatMap(c => (c.discovered || []).filter(d => d.role_first));
let filled = 0;
for (const x of det) {
  const id = String(x.jobId || x.job_id || x.id || linkedInJobId(x.jobUrl || x.url || x.link || '') || '');
  const d = chosen.find(z => z.li_link && linkedInJobId(z.li_link) === id);
  if (!d) continue;
  const text = clean(x.description || x.descriptionText || x.jobDescription || stripHtml(x.descriptionHtml || '')).slice(0, 6000);
  if (text.length >= 300 && (d.alert_only || text.length > String(d.description || '').length)) { d.description = text; d.alert_only = false; d.snippet = text.slice(0, 400); filled++; }
  if (srcReposted(x)) d.reposted = true;
  if (!/Apify details/.test(d.found_by || '')) d.found_by = [d.found_by, 'Apify details'].filter(Boolean).join(', ');
  const rel = srcRelMs(x.postedAgo || x.postedTimeAgo || x.postedAtRelative || '');
  const at = rel != null ? rel : srcMs(x.postedAt || x.listedAt || x.postedDate || x.datePosted);
  if (at != null && /alert email|linkedin search/.test(d.date_source || '')) Object.assign(d, { date_ms: at, date_source: 'linkedin (Apify details, approximate)', date_trusted: true });
  const handle = handleOf(x.jobPosterProfileUrl || x.posterProfileUrl || x.recruiterProfileUrl || '');
  if (!d.poster && handle && (x.jobPosterName || x.posterName)) d.poster = { handle, name: titleCase(clean(x.jobPosterName || x.posterName)), headline: clean(x.jobPosterTitle || x.posterTitle || '') };
}
info.filled = filled;
info.full_after = chosen.filter(srcHasText).length;
info.usd = Math.round((R.url ? (info.asked || 0) * ((((SRC.apify || {}).details || {}).est_usd_per_job) || 0) : 0) * 1000) / 1000;
// a chosen role still without its full text is not scored (the model would score skills and domain at 0 from a card): it goes
// back to the waiting list for a later run, and a company left with no role of its own is not researched
const intake = (items[0] || {})._intake || null;
const unread = chosen.filter(d => !srcHasText(d));
const newHolds = [];
const toWaiting = d => { if (intake) intake.role_first = { ...(intake.role_first || {}), waiting: [...((intake.role_first || {}).waiting || []), { ...d, role_first: undefined, rf_rank: undefined, rf_of: undefined, description: String(d.description || '').slice(0, 4000), waiting_since: d.waiting_since || CFG.today }] }; };
// score-v23: a role whose new text (Apify details) fails the checks Intake could not run without it is held now, not scored
const failed = chosen.filter(d => srcHasText(d)).map(d => ({ d, why: srcTextCheck(d, d.market) })).filter(x => x.why);
const gone = new Set([...unread, ...failed.map(x => x.d)]);
for (const c of items) if (!c.sentinel && !c.rf_reserve) c.discovered = (c.discovered || []).filter(d => !gone.has(d));
for (const d of unread) {
  toWaiting(d);
  newHolds.push(holdRow(d.company, d.title, 'not scored', `Not scored today: no job description yet (Apify details ${R.url ? (detOk === false ? 'failed' : 'did not return it') : 'not run'}). Tried again on later runs while within ${CFG.freshness_days} days; open the link if it interests you. ${cleanLink(d.link)}`, '', cleanLink(d.link)));
}
for (const { d, why } of failed) newHolds.push(holdRow(d.company, d.title, why.stage, `${why.reason} ${cleanLink(d.link)}`, '', cleanLink(d.link)));
if (unread.length) info.not_scored_no_text = unread.length;
if (failed.length) info.held_after_text = failed.length;
// score-v23: the reserve takes the places that came free, best first; the rest of the reserve waits like any role not chosen
const reserves = items.filter(c => c.rf_reserve);
const freed = gone.size;
reserves.forEach((c, i) => {
  if (i < freed) { c.rf_reserve = false; return; }
  for (const d of c.discovered || []) {
    toWaiting(d);
    newHolds.push(holdRow(d.company, d.title, 'not scored', `Not scored today: ranked ${d.rf_rank || '?'} of ${d.rf_of || '?'} (the best ${((SRC.role_first) || {}).max_scored || 15} a run are scored). Tried again on later runs while within ${CFG.freshness_days} days. ${cleanLink(d.link)}`, '', cleanLink(d.link)));
  }
  c.discovered = [];
});
info.reserve_used = Math.min(freed, reserves.length);
const kept = items.filter(c => c.sentinel || !c.role_first || (c.discovered || []).length);
if (intake && info.chosen) {
  intake.holds = [...(intake.holds || []), ...newHolds, holdRow('(role-first)', '', 'intake',
    `Descriptions: ${info.full_after} of ${info.chosen} roles chosen for scoring have their full text (${info.full_before} before Apify details; details asked for ${info.asked || 0}` +
    `${R.url ? `, filled ${filled}${detOk === false ? `, failed: ${info.error}` : ''}` : info.need ? `, none: budget $${info.budget_usd}` : ''}).` +
    `${unread.length ? ` ${unread.length} without text wait for a later run instead of being scored.` : ''}` +
    `${failed.length ? ` ${failed.length} held once their text was read (years, language or US residence).` : ''}` +
    `${info.reserve_used ? ` ${info.reserve_used} from the reserve scored in their place.` : ''}`, '')];
  intake.role_details = info;
}
if (!kept.length) return [{ json: { sentinel: true, _intake: intake } }];
if (intake && kept[0] !== items[0]) { delete items[0]._intake; kept[0]._intake = intake; }
return kept.map(json => ({ json }));
