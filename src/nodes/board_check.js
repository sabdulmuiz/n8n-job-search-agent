// DAILY BOARD CHECK, step 2 (score-v12): what the boards say today.
//  - hot: companies with a new matching role (a track title, not excluded or senior, in your markets, first published
//    within freshness_days, not in Pipeline or Holds). Intake researches them in full, ahead of the queue.
//    B4: only roles that could become a Pipeline row count (no language, senior or US time-zone title), and a
//    company already at its active-role limit is left alone; the summary lists both.
//  - expired: Shortlisted Pipeline rows whose job ID the board no longer lists. Only a board that answered with its
//    list counts, and only a row whose job ID is known (Job ID column, or the ID in its link).
//  - score-v20: companies' own careers sites (Build Board Checks' careers_sites) are read here with the careers-site
//    readers, a few at a time, each paced; a site with no dates in its list has its new matching titles' job pages read
//    (board_check_details). A site that blocks the agent is listed in careers_blocked (Target Companies: "Google only").
//@helpers
//@careers
const reqs = $('Build Board Checks').all().map(i => i.json || {});
const started = (reqs[0] || {}).started || Date.now();
const ms = v => { if (v == null || v === '') return null; const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? t : null; };
const known = new Set();   // links already in Pipeline or Holds
const pipeIds = new Set();
const shortlisted = [];
for (const r of readRows('Read Pipeline')) {
  for (const l of [cellOf(r, 'Job Link'), cellOf(r, 'Apply Link')].filter(Boolean)) known.add(canonUrl(l));
  if (cellOf(r, 'Job ID')) pipeIds.add(lc(cellOf(r, 'Job ID')));
  if (lc(cellOf(r, 'Status')) === 'shortlisted') shortlisted.push(r);
}
// B4: active Pipeline rows per company (a company at its limit gets nothing from the board check)
const activeBy = new Map();
for (const r of readRows('Read Pipeline')) if (isActiveStatus(cellOf(r, 'Status'))) { const k = normName(cellOf(r, 'Company')); (activeBy.get(k) || activeBy.set(k, []).get(k)).push(cellOf(r, 'ID')); }
// score-v16: companies the run will not research are left alone too (as in Intake): on Suppression, a Target Companies
// status that is never researched (Parked), or a Rejected / Withdrawn Pipeline row in the last skip_company_days
const statusIn = (s, list) => list.some(x => lc(x) === lc(s));
const runSkips = new Map();
for (const r of readRows('Read Suppression')) if (lc(cellOf(r, 'Type')) === 'company' && cellOf(r, 'Value')) runSkips.set(normName(cellOf(r, 'Value')), 'suppressed');
for (const r of readRows('Read Target Companies')) if (statusIn(cellOf(r, 'Status'), (CFG.targets || {}).never || [])) runSkips.set(normName(cellOf(r, 'Company')), cellOf(r, 'Status'));
for (const r of readRows('Read Pipeline')) if (statusIn(cellOf(r, 'Status'), CFG.skip_company_statuses || [])) {
  const t = Math.max(...['Date Added', 'Applied Date', 'Outreach Date', 'Interview Date'].map(k => toMs(cellOf(r, k))).filter(Number.isFinite), -Infinity);
  if (!Number.isFinite(t) || daysAgo(t) <= (CFG.skip_company_days || 0)) runSkips.set(normName(cellOf(r, 'Company')), `${cellOf(r, 'Status')}, Pipeline ID ${cellOf(r, 'ID')}`);
}
const BC = CFG.board_check || {};
const unusable = t => sdrTitle(t) ? 'SDR/BDR' : languagesIn(t).length ? 'language' :   // score-v16: SDR/BDR titles are held in every market
   SENIOR_TITLE.test(lc(expandAbbr(t))) || ((BC.unusable_title_words || []).some(w => hasKw(t, w)) && !(BC.junior_title_words || []).some(w => hasKw(t, w))) ? 'senior'
  : (BC.us_time_words || []).some(w => hasKw(t, w)) ? 'US time zone' : '';
const skipped = [];
for (const r of readRows('Read Holds')) for (const l of holdLinks(r)) known.add(canonUrl(l));   // score-v23: grouped rows list several
// the same posting under another link (your Job Link on job-boards.greenhouse.io, the board's link on the company site): by job ID
const knownIds = new Set();
for (const r of readRows('Read Target Companies')) for (const u of String(cellOf(r, 'Job Link', 'Job Links') || '').split(/[\s,;|]+/)) known.add(canonUrl(u));
for (const k of known) { const b = boardPostingId(k); if (b) knownIds.add(b.join(':')); }
const tracks = Object.keys(CFG.tracks);
// score-v18: a consulting company's plain consultant / analyst / associate titles count (its Sector decides)
const sectorBy = new Map(readRows('Read Target Companies').map(r => [normName(cellOf(r, 'Company')), cellOf(r, 'Sector')]));
// 21 Nov 2026: a company's own tracks (Track Fit), as research uses them, so "a new matching role" means the same in both
// (the board check flagged Experian's Product Manager roles, which research then counted off-track for a BA company)
const fitBy = new Map(readRows('Read Target Companies').map(r => [normName(cellOf(r, 'Company')), tracksForFit(cellOf(r, 'Track Fit', 'Track'))]));
const tracksOf = cos => { const t = [...new Set((cos || []).flatMap(c => fitBy.get(normName(c)) || []))]; return t.length ? t : tracks; };
const hot = [], lists = new Map(), failed = [];
const seenBefore = (reqs[0] || {}).seen || {}, seenNow = {};
const boardLists = [];   // [request, postings] from the boards' APIs and the careers sites
$input.all().forEach((it, i) => {
  const r = reqs[i] || {};
  if (!r.url) return;
  const raw = it.json && it.json.data;
  if ((it.json && it.json.error) || raw == null) { failed.push(`${r.ats}/${r.slug}`); return; }
  let d;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { failed.push(`${r.ats}/${r.slug}`); return; }
  const jobs = r.ats === 'lever' ? d : r.ats === 'pinpoint' ? (d && d.data) : r.ats === 'smartrecruiters' ? (d && d.content) : (d && d.jobs);
  if (!Array.isArray(jobs)) { failed.push(`${r.ats}/${r.slug}`); return; }
  const postings = jobs.filter(j => r.ats !== 'ashby' || j.isListed !== false).map(j => {
    if (r.ats === 'greenhouse') return { id: String(j.id), title: clean(j.title), url: j.absolute_url || '', location: clean(j.location && j.location.name), remote: false, posted: ms(j.first_published) };
    if (r.ats === 'lever') { const c = j.categories || {}; return { id: lc(j.id), title: clean(j.text), url: j.hostedUrl || '', location: clean([c.location].concat(c.allLocations || []).filter(Boolean).join('; ')), remote: lc(j.workplaceType) === 'remote', posted: ms(j.createdAt) }; }
    if (r.ats === 'ashby') return { id: lc(j.id), title: clean(j.title), url: j.jobUrl || j.applyUrl || '', location: clean([j.location].concat((j.secondaryLocations || []).map(s => s.location)).filter(Boolean).join('; ')), remote: j.isRemote === true || lc(j.workplaceType) === 'remote', posted: ms(j.publishedAt) };
    if (r.ats === 'pinpoint') {
      // B7: no posting date on Pinpoint. A posting counts from the day a check first saw it; the first check of a board
      // only records what is there (those postings keep no date, so they are never "new")
      const L = j.location || {}, id = lc((String(j.path || j.url || '').match(/postings\/([0-9a-f-]{20,})/i) || [])[1] || j.id);
      const key = 'pinpoint:' + r.slug, before = seenBefore[key];
      const first = before ? ((before.ids || {})[id] || { first: CFG.today, baseline: false }) : { first: CFG.today, baseline: true };
      (seenNow[key] = seenNow[key] || { checked: CFG.today, ids: {} }).ids[id] = first;
      return { id, title: clean(j.title), url: j.url || '', location: clean([L.city, L.province, L.name].filter(Boolean).join(', ')), remote: lc(j.workplace_type) === 'remote',
        posted: first.baseline ? null : Date.parse(first.first + 'T00:00:00Z') };
    }
    if (r.ats === 'smartrecruiters') { const L = j.location || {}; return { id: lc(j.id), title: clean(j.name), url: `https://jobs.smartrecruiters.com/${encodeURIComponent((j.company && j.company.identifier) || r.slug)}/${j.id}`,
      location: clean(L.fullLocation || [L.city, L.region, L.country].filter(Boolean).join(', ')), remote: L.remote === true, posted: ms(j.releasedDate) }; }
    return { id: lc(j.shortcode || j.code || j.id), title: clean(j.title), url: j.url || j.shortlink || j.application_url || '', location: clean([j.city, j.state, j.country].filter(Boolean).join(', ')), remote: j.telecommuting === true, posted: ms(j.published_on) };
  });
  lists.set(r.ats + ':' + lc(r.slug), postings);   // looked up in lower case (score-v23: SmartRecruiters keeps its case in the request)
  boardLists.push([r, postings]);
});
// score-v20: the careers sites, a few at a time (each site paced on its own), within careers_time_s
const sitesToRead = (reqs[0] || {}).careers_sites || [];
const careers_blocked = [], careers_failed = [], careers_late = [];
let careersRead = 0, careersRequests = 0;
const csTrack = r => (r.companies || []).map(c => sectorBy.get(normName(c))).find(Boolean);
const readers_used = [];   // 21 Nov 2026: rows with a browser fallback: which reader was used
const readSite = async r => {
  const get = careersGet(o => this.helpers.httpRequest(o));
  const want = p => p.posted_ms == null && !!titleTrack(p.title || p.link_words || '', tracks, csTrack(r)) && !excludedTitle(lc(p.title || p.link_words || ''))
    && marketInfo(p.location, p.remote).market !== 'Other' && !known.has(canonUrl(p.url));
  let res = await readCareers(r.site, get, { want, max_details: (CFG.careers_sites || {}).board_check_details ?? 4 });
  careersRequests += get.stats.requests;
  // 21 Nov 2026: the job system first; when it blocks and the row has a browser fallback, that morning's browser list is used
  // (the row stays on the job system: Build Run Output only adds a Notes line). Which reader was used goes in the summary.
  if (res.status === 'blocked' && r.fallback) {
    const fbRes = await readCareers(careersSiteOf('browser', r.fallback, ''), get, { want, max_details: 0 });
    careers_blocked.push({ platform: r.ats, board: r.slug, companies: r.companies, note: res.note, fallback: r.fallback, fallback_ok: fbRes.status === 'ok' });
    readers_used.push(`${(r.companies || [])[0] || r.slug}: ${fbRes.status === 'ok' ? 'browser fallback' : 'none'} (${r.ats} blocked${fbRes.status === 'ok' ? '' : '; browser list ' + fbRes.status})`);
    if (fbRes.status !== 'ok') return;
    res = fbRes;
  } else if (r.fallback) readers_used.push(`${(r.companies || [])[0] || r.slug}: ${r.ats}${res.status === 'ok' ? '' : ' (' + res.status + ')'}`);
  if (res.status === 'blocked') { careers_blocked.push({ platform: r.ats, board: r.slug, companies: r.companies, note: res.note }); return; }
  if (res.status !== 'ok') { careers_failed.push(`${r.ats}/${r.slug}`); return; }
  careersRead++;
  // score-v20: a posting the site gives no date for (list and job page) is dated by the day a check first saw it, as on
  // Pinpoint. The first check of a site only records what is there (baseline: never "new"). Lists can be partial, so the
  // record keeps earlier IDs for first_seen_keep_days.
  const key = `${r.ats}:${r.slug}`, before = seenBefore[key], undated = res.postings.filter(p => p.title && p.posted_ms == null);
  if (undated.length || before) {
    const rec = { checked: CFG.today, ids: {} }, keep = (CFG.careers_sites || {}).first_seen_keep_days || 90;
    for (const [id, x] of Object.entries((before || {}).ids || {})) if (daysAgo(Date.parse(x.first + 'T00:00:00Z')) <= keep) rec.ids[id] = x;
    for (const p of undated) {
      const id = lc(p.id), f = rec.ids[id] || (rec.ids[id] = { first: CFG.today, baseline: !before });
      if (!f.baseline) p.posted_ms = Date.parse(f.first + 'T00:00:00Z');
    }
    seenNow[key] = rec;
  }
  boardLists.push([r, res.postings.filter(p => p.title).map(p => ({ id: lc(p.id), title: p.title, url: p.url, location: p.location, remote: !!p.remote, posted: p.posted_ms }))]);
};
{
  const queue = sitesToRead.slice(), budget = started + (BC.careers_time_s || 200) * 1000;
  const worker = async () => { while (queue.length) { const r = queue.shift(); if (Date.now() > budget) { careers_late.push(`${r.ats}/${r.slug}`); continue; } await readSite(r); } };
  await Promise.all(Array.from({ length: Math.max(1, BC.careers_parallel || 4) }, worker));
}
for (const [r, postings] of boardLists) {
  if (!(r.companies || []).length) continue;
  const roles = postings.filter(p => p.posted != null && daysAgo(p.posted) <= CFG.freshness_days
    && titleTrack(p.title, tracksOf(r.companies), (r.companies || []).map(c => sectorBy.get(normName(c))).find(Boolean)) && !excludedTitle(lc(p.title)) && !seniorHold(p.title, tracksOf(r.companies))
    && !known.has(canonUrl(p.url)) && !knownIds.has(`${r.ats}:${lc(p.id)}`) && !pipeIds.has(lc(`${r.ats}:${r.slug}:${p.id}`))
    && ['', 'Other'].indexOf(marketInfo(p.location, p.remote).market) < 0);
  if (!roles.length) continue;
  const skip = r.companies.map(c => runSkips.get(normName(c))).find(Boolean);
  if (skip) { skipped.push(`${r.companies[0]} (not researched now: ${skip})`); continue; }
  const full = r.companies.map(c => ({ c, ids: activeBy.get(normName(c)) || [] })).find(x => x.ids.length >= activeLimit(x.c));
  if (full) { skipped.push(`${r.companies[0]} (active role, Pipeline ID ${full.ids.join(' and ')})`); continue; }
  const usable = roles.filter(p => !unusable(p.title));
  if (!usable.length) { skipped.push(`${r.companies[0]} (${[...new Set(roles.map(p => unusable(p.title)))].join(', ')} titles only)`); continue; }
  hot.push({ companies: r.companies, board: `${r.ats}:${r.slug}`, roles: usable.map(p => ({ title: p.title, url: p.url, posted: new Date(p.posted).toISOString().slice(0, 10) })) });
}
// score-v23: what each target's board or careers site lists today, for Intake: the on-track titles with their first-published
// dates (a job source's copy of the same role takes the board's date before it is chosen), and the targets whose list was read
const board_titles = {}, board_read = [];
for (const [r, postings] of boardLists) for (const c of r.companies || []) {
  const k = normName(c); board_read.push(k);
  const list = board_titles[k] || (board_titles[k] = []);
  for (const p of postings) if (titleTrack(p.title, tracks, sectorBy.get(k)) && list.length < 400)
    list.push({ title: p.title, posted: p.posted == null ? null : new Date(p.posted).toISOString().slice(0, 10), id: `${r.ats}:${r.slug}:${p.id}`, url: p.url, location: p.location || '' });
}
for (const [k, v] of Object.entries(seenBefore)) if (!seenNow[k]) seenNow[k] = v;   // a board that did not answer keeps its record
const pinpoint_seen = {};   // job ID -> first-seen date, for Find Roles (only postings a check saw arrive): Pinpoint and undated careers sites
for (const [k, v] of Object.entries(seenNow)) for (const [id, x] of Object.entries(v.ids || {})) if (!x.baseline) pinpoint_seen[k + ':' + id] = x.first;
// Shortlisted rows whose posting is gone from a board that answered
const expired = [];
for (const r of shortlisted) {
  let ats = '', slug = '', id = '';
  const jid = String(cellOf(r, 'Job ID') || '').split(':');
  if (jid.length >= 3) [ats, slug, id] = [jid[0], lc(jid[1]), lc(jid.slice(2).join(':'))];
  else {
    const link = [cellOf(r, 'Job Link'), cellOf(r, 'Apply Link')].find(u => boardOf(u || '') && boardPostingId(u || ''));
    if (!link) continue;
    [ats, slug] = [boardOf(link)[0], lc(boardOf(link)[1])]; id = lc(boardPostingId(link)[1]);
  }
  const list = lists.get(ats + ':' + slug);
  if (!list || !id || list.some(p => lc(p.id) === id)) continue;
  expired.push({ id: cellOf(r, 'ID'), company: cellOf(r, 'Company'), role: cellOf(r, 'Role'), job_id: `${ats}:${slug}:${id}` });
}
// 27 Nov 2026 pm2 (A2): a pick (APPLY TODAY) with no job ID from a board, at a company whose own job board answered today,
// that the board no longer lists by its exact title is Expired with a Notes line. When that board did not answer, the pick
// loses its mark with a Notes line instead (pick_unread; Build Run Output). Careers-site lists are partial and do not count.
const BOARD_ATS = new Set(['greenhouse', 'ashby', 'lever', 'workable', 'smartrecruiters', 'pinpoint']);
const coLists = new Map(), coFailed = new Map();
for (const [r, postings] of boardLists) if (BOARD_ATS.has(r.ats)) for (const c of r.companies || []) coLists.set(normName(c), { board: `${r.ats}:${r.slug}`, postings });
for (const r of reqs) if (r.url && BOARD_ATS.has(r.ats) && failed.includes(`${r.ats}/${r.slug}`)) for (const c of r.companies || []) if (!coLists.has(normName(c))) coFailed.set(normName(c), `${r.ats}/${r.slug}`);
const pick_unread = [];
for (const r of shortlisted) {
  const id = String(cellOf(r, 'ID')), co = cellOf(r, 'Company'), role = cellOf(r, 'Role');
  if (!pickRankOf(cellOf(r, 'Next Action')) || expired.some(e => String(e.id) === id)) continue;
  const hasId = String(cellOf(r, 'Job ID') || '').split(':').length >= 3 || [cellOf(r, 'Job Link'), cellOf(r, 'Apply Link')].some(u => boardOf(u || '') && boardPostingId(u || ''));
  const k = normName(co), L = coLists.get(k);
  if (L && !hasId) {
    const want = normRole(role);
    if (want && !L.postings.some(p => normRole(p.title) === want))
      expired.push({ id, company: co, role, job_id: '', note: `Expired ${CFG.today}: "${role}" is no longer on ${co}'s own board (${L.board}) by its exact title, set by agent (board check).` });
  } else if (!L && coFailed.has(k)) pick_unread.push({ id, company: co, role, note: `APPLY TODAY mark removed ${CFG.today}: ${co}'s own board (${coFailed.get(k)}) could not be read, so the posting could not be confirmed open (board check).` });
}
const seconds = Math.round((Date.now() - started) / 100) / 10;
const checked = reqs.filter(r => r.url).length;
const summary = `Board check: ${checked} boards read in ${seconds} s (${failed.length} did not answer${failed.length ? ': ' + failed.slice(0, 10).join(', ') : ''}); `
  + (sitesToRead.length ? `careers sites: ${careersRead} of ${sitesToRead.length} read (${careersRequests} requests)${careers_blocked.filter(b => !b.fallback).length ? `, ${careers_blocked.filter(b => !b.fallback).length} blocked the agent (now Google only: ${careers_blocked.filter(b => !b.fallback).map(b => b.companies[0] || b.board).join(', ')})` : ''}${careers_failed.length ? `, ${careers_failed.length} did not answer` : ''}${careers_late.length ? `, ${careers_late.length} left for time` : ''}; ` : '')
  + `${hot.length} companies with a new matching role${hot.length ? ' (' + hot.map(h => h.companies[0]).join(', ') + ')' : ''}; `
  + (skipped.length ? `${skipped.length} with new roles left alone: ${skipped.slice(0, 12).join(', ')}; ` : '')
  + `${expired.length} Shortlisted rows no longer listed${expired.length ? ' (' + expired.map(e => 'ID ' + e.id).join(', ') + ')' : ''}.`
  + (readers_used.length ? ` Readers: ${readers_used.join('; ')}.` : '')
  + (pw => pw && (pw.source === 'on battery' || pw.dark_wake) ? ` Mac at the browser reader: ${pw.source}${pw.dark_wake ? ', after a dark wake' : ''}.` : '')(   // 27 Nov 2026
    (() => { try { return (($('Browser Jobs').first().json || {}).browser || {}).power; } catch (e) { return null; } })());
return [{ json: { hot, skipped, expired, pick_unread, board_titles, board_read: [...new Set(board_read)], seen: seenNow, pinpoint_seen, boards_checked: checked, boards_failed: failed, careers_read: careersRead, careers_blocked, careers_failed, careers_late, readers_used, seconds, summary } }];
