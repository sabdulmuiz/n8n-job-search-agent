// SOURCES, step 3 (Batch C, score-v21): LinkedIn, read logged out. Public pages only, with the honest User-Agent and a random
// pause of pause_s seconds between two pages. First the daily public job search (then the open check, since 20 Nov 2026) (past 24 hours, top titles per market,
// search_pages loads a day), then the job pages of roles no one has read yet (job_pages a day): the text, the date and the
// poster, best-ranked roles first (score-v22). The first sign-in wall, CAPTCHA, block or error stops LinkedIn for the rest of
// the day, with no retry. Roles still unread wait: Apify's details actor reads only those chosen for scoring (after Intake).
//@helpers
//@careers
//@sources
const t0 = Date.now();
const P = $('Plan Sources').first().json.plan || {};
const S = $input.first().json || {};
const merged = S.merged || [];
const LI = SRC.linkedin || {};
const li = { search: 0, job: 0, stopped: '', found: 0, new: 0, read: 0 };
let searchLeft = (P.li || {}).search_left || 0, jobLeft = (P.li || {}).job_left || 0;
const [pa, pb] = LI.pause_s || [4, 11];
const UA = (CFG.careers_sites || {}).user_agent;
let first = true, lastLiAt = 0;
const page = async url => {
  if (!first) await srcSleep(srcRand(pa, pb) * 1000);
  first = false;
  lastLiAt = Date.now();
  if (!li.first_at) li.first_at = new Date(lastLiAt).toISOString();   // 21 Nov 2026: reported in the (sources) line
  li.last_ms = lastLiAt;
  const res = await this.helpers.httpRequest({ url, method: 'GET', headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' },
    timeout: 20000, returnFullResponse: true, ignoreHttpStatusErrors: true });
  const status = res.statusCode || 0, text = typeof res.body === 'string' ? res.body : String(res.body || '');
  const head = text.slice(0, 6000);
  if (status === 999 || status === 429 || status === 403) throw new Error(`blocked (HTTP ${status})`);
  // A wall: a sign-in or security title, or LinkedIn's wall and challenge pages. Logged-out pages also carry "Sign in" links and
  // script words, so those alone do not count; a page with no job cards or job text stops LinkedIn below as well.
  const tm = head.match(/<title>([^<]{0,120})/i), title = tm ? tm[1] : '';
  if (/\b(sign[ -]?in|sign[ -]?up|log[ -]?in|join linkedin|security verification|security check)\b/i.test(title) || /<form[^>]+(checkpoint\/challenge|captcha)/i.test(head) || /^https?:\/\/[^/]*linkedin\.com\/(authwall|login|checkpoint)/i.test(String((res.headers || {}).location || '')))
    throw new Error(`sign-in wall or bot check (title "${clean(title).slice(0, 60)}")`);
  if (status >= 400) throw new Error(`HTTP ${status}`);
  return text;
};
// 28 Nov 2026: a stop on this run's very first LinkedIn request is recorded (first_blocked); two days running = no search next day
const stop = why => { li.stopped = `${CFG.today}: ${why}`; if (li.search + li.job <= 1) li.first_blocked = true; searchLeft = 0; jobLeft = 0; };
// 21 Nov 2026: LinkedIn's first page waits until min_gap_min after this Mac's last LinkedIn request (a Run Now soon after the
// morning run skips LinkedIn for that run; nothing is marked stopped for the day)
{ const prev = Number((P.li || {}).last_ms || 0), gap = Number(LI.min_gap_min ?? 15) * 60000;
  if (prev && Date.now() - prev < gap) { li.spaced = `skipped this run: the last LinkedIn request was ${Math.round((Date.now() - prev) / 60000)} min ago (less than ${LI.min_gap_min ?? 15})`; searchLeft = 0; jobLeft = 0; } }
// 28 Nov 2026: fewer LinkedIn reads. No search when Apify's LinkedIn search already returned skip_search_apify roles this run, or
// when LinkedIn blocked its first request on each of the last block_days days (Plan Sources: plan.li.backoff). Job pages and the open check stay.
{ const nApify = merged.filter(m => (m.sources || []).includes('apify_li')).length, lim = Number(LI.skip_search_apify || 0);
  if (searchLeft > 0 && lim > 0 && nApify >= lim) { li.search_skipped = `search skipped: Apify LinkedIn returned ${nApify} roles this run (${lim}+)`; searchLeft = 0; }
  else if (searchLeft > 0 && (P.li || {}).backoff) { li.search_skipped = `search skipped: ${P.li.backoff}`; searchLeft = 0; } }
const byKey = new Map(merged.map(m => [m.key, m]));
for (const m of merged) for (const u of m.links) byKey.set(srcJobKey(u), m);
const byFuzzy = new Map(merged.map(m => [srcFuzzy(m), m]));

const tS = Date.now();

// ---- the daily public search ----
// 20 Nov 2026: before the open check, so LinkedIn's first page of the day is a search page (the open check met a 429 on its
// first job page three days running and no search page was read)
const order = (LI.searches || []).filter(s => !runFocus() || s.market === runFocus());   // 2 Dec 2026 (Part B): the focus market only
for (const s of order) {
  if (searchLeft <= 0 || Date.now() - tS > 120000) break;
  searchLeft--; li.search++;
  let html;
  try { html = await page(liSearchUrl(s.titles, s.location, 24, [])); } catch (e) { stop(`search page: ${clean(e.message || e).slice(0, 80)}`); break; }
  const cards = parseLiSearch(html);
  // no job cards at all: a wall, a bot check or a changed page; stop for the day (a quiet search still shows "no matching jobs")
  if (!cards.length && !/no matching jobs|we couldn.t find a match|0 .{0,20}jobs in/i.test(html)) { stop('search page: no job cards (sign-in wall, bot check or changed page)'); break; }
  for (const card of cards) {
    li.found++;
    const link = `https://www.linkedin.com/jobs/view/${card.id}/`;
    const c = { title: card.title, company: card.company, location: card.location, ...srcMarket(card.location, /remote/i.test(card.location)) };
    if (srcDrop(c)) continue;
    const k = 'linkedin:' + card.id, have = byKey.get(k) || byFuzzy.get(srcFuzzy(c));
    if (have) { if (!have.found_by.includes('LinkedIn search')) have.found_by.push('LinkedIn search'); if (!have.li_link) { have.li_link = link; have.links.push(link); } continue; }
    const day = srcMs(card.date);
    const m = { ...c, links: [link], link, li_link: link, key: k, found_by: ['LinkedIn search'], sources: ['li_search'], description: '', poster: null, salary: '', alert: null,
      date_ms: day, date_source: day != null ? `linkedin search ("${card.date}", to the day)` : 'none', date_trusted: day != null };
    merged.push(m); byKey.set(k, m); byFuzzy.set(srcFuzzy(c), m); li.new++;
  }
}

// ---- open check (score-v30): are the postings of open Pipeline rows still open? Picks first. ----
const OC = CFG.open_check || {};
const open_check = { checked: [], closed: [], posting_closed: [], open: 0, not_checked: [], checked_ids: {}, routes: { linkedin: 0, company_page: 0, fallback: 0 }, unchecked_rows: 0 };
if (OC.enabled && !backlogRun()) {   // 2 Dec 2026 (Part G): no open check in the evening backlog run
  const t1 = Date.now(), todayDay = Math.floor((Date.parse(CFG.today + 'T00:00:00Z') - XL_EPOCH) / 864e5);
  const queue = openCheckQueue(readRows('Read Pipeline'), (P.state || {}).open_checked || {}, todayDay);
  const liBack = (P.li || {}).oc_backoff || '';   // 29 Nov 2026: blocked on its first request yesterday: no LinkedIn job pages here today
  const liOff = !!(P.li || {}).stopped || !!li.spaced || !!liBack;   // 27 Nov 2026: LinkedIn unusable for the whole run
  if (liBack) open_check.li_skipped = `LinkedIn job pages skipped: ${liBack} (company pages only)`;
  let liLeft = liBack ? 0 : Math.min(Number(OC.max_linkedin || 0), jobLeft), pagesLeft = Number(OC.max_pages || 0), fbLeft = Number(OC.fallback_pages || 0);
  // score-v32: once LinkedIn stops at a wall, the rest of the rows are checked on the company's own posting (fallback_pages more);
  // a site that blocks or asks for a sign-in is left alone for the rest of the run (blockedHosts), never retried
  const blockedHosts = new Set();
  const UA2 = UA;
  // 28 Nov 2026: a pick with no company link of its own is checked against what is already known for free: its company's own board
  // as today's board check read it (the same title listed = open), then the Careers Page in Target Companies (one GET; the title on
  // the page = open; not on it = not checked, since a careers page may load its list later). No search is made.
  const bcList = (() => { try { return $('Board Check').first().json || {}; } catch (e) { return {}; } })();
  const careersPage = new Map();
  try { for (const r of readRows('Read Target Companies')) { const u = clean(unlink(cellOf(r, 'Careers Page'))); if (/^https?:\/\//i.test(u) && !/linkedin\.com/i.test(u)) careersPage.set(normName(cellOf(r, 'Company')), u); } } catch (e) { /* no targets read */ }
  open_check.pick_routes = [];
  const closeIt = (q, status, where) => {
    if (q.later) open_check.posting_closed.push({ id: q.id, company: q.company, role: q.role, where });
    else open_check.closed.push({ id: q.id, company: q.company, role: q.role, status, where });
  };
  for (const q of queue) {
    if (Date.now() - t1 > Number(OC.time_s || 150) * 1000) { open_check.not_checked.push({ id: q.id, company: q.company, why: 'time limit' }); continue; }
    let done = false, any = false, route = '';
    if (q.li) {
      if (liLeft > 0 && jobLeft > 0) {
        liLeft--; jobLeft--; li.job++; any = true;
        // 20 Nov 2026: at least linkedin_gap_s between two LinkedIn pages here (on top of the usual random pause)
        const gap = Number(OC.linkedin_gap_s || 0) * 1000 - (Date.now() - lastLiAt);
        if (lastLiAt && gap > 0) await srcSleep(gap);
        let html = null;
        try { html = await page(`${CFG.endpoints.linkedin_jobs}/${linkedInJobId(q.li)}/`); } catch (e) { stop(`job page (open check): ${clean(e.message || e).slice(0, 80)}`); liLeft = 0; any = false; }
        if (html != null) {
          open_check.routes.linkedin++; route = 'LinkedIn';
          const vis = lc(visibleText(html));
          if ((OC.linkedin_phrases || []).some(p => vis.includes(lc(p)))) { closeIt(q, 'Expired', `LinkedIn: "No longer accepting applications"`); done = true; }
          else if (!parseLinkedInJob(html)) { stop('job page (open check): no job text (sign-in wall or changed page)'); liLeft = 0; any = false; }
        }
      }
    }
    // 27 Nov 2026: LinkedIn that is unusable for this whole run (stopped earlier today, or the 15-minute gap) counts as a wall too,
    // so the fallback pages are used; picks and candidates (groups 0-1, first in the queue) may also use the fallback pages once
    // max_pages is spent, so every pick is checked before any other row
    const liWall = (!!li.stopped || liOff) && (q.li || q.group > 1);
    const usePage = !done && q.page && !blockedHosts.has(hostOf(q.page)) && ((q.group <= 1 && (pagesLeft > 0 || fbLeft > 0)) || (liWall && fbLeft > 0));
    if (!done && q.page && blockedHosts.has(hostOf(q.page))) open_check.not_checked.push({ id: q.id, company: q.company, why: 'its site blocked the agent earlier this run' });
    if (usePage) {
      const fb = !(q.group <= 1 && pagesLeft > 0);
      if (fb) fbLeft--; else pagesLeft--;
      any = true;
      if (open_check.checked.length) await srcSleep(Number(OC.pause_ms || 1500));
      try {
        const px = (CFG.careers_sites || {}).proxy;   // tests only
        const res = await this.helpers.httpRequest({ url: px ? `${px}/${q.page.replace(/^https?:\/\//i, '')}` : q.page, method: 'GET', headers: { 'User-Agent': UA2, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' },
          timeout: 20000, returnFullResponse: true, ignoreHttpStatusErrors: true });
        const status = res.statusCode || 0, body = typeof res.body === 'string' ? res.body : JSON.stringify(res.body || '');
        const wall = status === 401 || status === 403 || status === 407 || status === 429 || status === 999 || /captcha|challenge-form|cf-chl|access denied/i.test(body.slice(0, 5000))
          || /<title>[^<]{0,80}\b(sign[ -]?in|log[ -]?in)\b/i.test(body.slice(0, 5000));
        if (status === 404 || status === 410) { closeIt(q, 'Expired', `job page gone (HTTP ${status})`); done = true; }
        else if (wall || status >= 400) { any = false; if (wall) blockedHosts.add(hostOf(q.page)); open_check.not_checked.push({ id: q.id, company: q.company, why: `job page HTTP ${status || 'error'}${wall ? ', sign-in or bot check' : ''} (not retried)` }); }
        else { const w = closedWording(body); if (w) { closeIt(q, 'Expired', `job page says "${w}"`); done = true; } }
      } catch (e) { any = false; open_check.not_checked.push({ id: q.id, company: q.company, why: `job page: ${clean(e.message || e).slice(0, 60)}` }); }
      if (any) { open_check.routes[fb ? 'fallback' : 'company_page']++; route = fb ? 'company page after LinkedIn stopped' : 'company page'; }
    }
    // 28 Nov 2026: picks and candidates with no company link: today's board check, then the Careers Page in Target Companies
    if (!any && !done && !q.page && q.group <= 1) {
      const k = normName(q.company), list = (bcList.board_titles || {})[k] || [], nt = normRole(q.role);
      const hit = nt.length >= 6 && list.find(x => normRole(x.title) === nt);
      const cp = careersPage.get(k);
      if (hit) { any = true; route = `its own board (today's board check lists "${clean(hit.title).slice(0, 60)}")`; open_check.routes.board = (open_check.routes.board || 0) + 1; }
      else if (cp && !blockedHosts.has(hostOf(cp)) && (pagesLeft > 0 || fbLeft > 0)) {
        if (pagesLeft > 0) pagesLeft--; else fbLeft--;
        if (open_check.checked.length) await srcSleep(Number(OC.pause_ms || 1500));
        try {
          const px = (CFG.careers_sites || {}).proxy;   // tests only
          const res = await this.helpers.httpRequest({ url: px ? `${px}/${cp.replace(/^https?:\/\//i, '')}` : cp, method: 'GET', headers: { 'User-Agent': UA2, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' },
            timeout: 20000, returnFullResponse: true, ignoreHttpStatusErrors: true });
          const status = res.statusCode || 0, body = typeof res.body === 'string' ? res.body : JSON.stringify(res.body || '');
          const wall = status === 401 || status === 403 || status === 407 || status === 429 || status === 999 || /captcha|challenge-form|cf-chl|access denied/i.test(body.slice(0, 5000))
            || /<title>[^<]{0,80}\b(sign[ -]?in|log[ -]?in)\b/i.test(body.slice(0, 5000));
          if (wall || status >= 400) { if (wall) blockedHosts.add(hostOf(cp)); open_check.not_checked.push({ id: q.id, company: q.company, why: `no company link; careers page HTTP ${status || 'error'}${wall ? ', sign-in or bot check' : ''} (not retried)` }); }
          else if (nt.length >= 6 && (' ' + normRole(visibleText(body)) + ' ').includes(' ' + nt + ' ')) { any = true; route = 'careers page in Target Companies (title listed)'; open_check.routes.careers_page = (open_check.routes.careers_page || 0) + 1; }
          else open_check.not_checked.push({ id: q.id, company: q.company, why: 'no company link; careers page in Target Companies read, title not on it (cannot tell)' });
        } catch (e) { open_check.not_checked.push({ id: q.id, company: q.company, why: `no company link; careers page: ${clean(e.message || e).slice(0, 60)}` }); }
      }
    }
    if (any) { open_check.checked.push(q.id); open_check.checked_ids[q.id] = CFG.today; if (!done) open_check.open++; }
    if (!any) open_check.unchecked_rows++;
    if (q.group === 0) open_check.pick_routes.push({ id: q.id, company: q.company, route: any ? route + (done ? ', closed' : '') : 'not checked' });   // 28 Nov 2026
    // 27 Nov 2026: the real reason a pick or candidate was not checked
    if (!any && q.group <= 1 && !open_check.not_checked.some(x => x.id === q.id)) {
      const liWhy = li.stopped ? `LinkedIn stopped this run (${li.stopped.replace(/^\d{4}-\d{2}-\d{2}: /, '')})` : (P.li || {}).stopped ? `LinkedIn stopped earlier today (${String(P.li.stopped).replace(/^\d{4}-\d{2}-\d{2}: /, '')})`
        : li.spaced ? 'LinkedIn skipped this run (15-minute gap)' : liBack ? `LinkedIn job pages skipped today (${liBack})` : 'LinkedIn page budget used';
      const why = !q.li && !q.page ? 'no link to check' : q.page ? `page budget used (${Number(OC.max_pages || 0)} + ${Number(OC.fallback_pages || 0)} pages)${q.li ? `; ${liWhy}` : ''}` : `${liWhy}, and no company link`;
      open_check.not_checked.push({ id: q.id, company: q.company, why });
    }
  }
  open_check.time_s = Math.round((Date.now() - t1) / 1000);
}
// ---- job pages: roles whose text no one has read (a LinkedIn link and no description) ----
const tJ = Date.now();
const unread = merged.filter(m => m.li_link && m.description.length < 300);
// score-v22: the best-ranked roles first (srcPriority: SALES last, estimated tier, tech company, track priority, newest)
unread.sort(srcPriority);
for (const m of unread) {
  if (jobLeft <= 0 || Date.now() - tJ > 230000) break;
  jobLeft--; li.job++;
  let html;
  try { html = await page(`${CFG.endpoints.linkedin_jobs}/${linkedInJobId(m.li_link)}/`); } catch (e) { stop(`job page: ${clean(e.message || e).slice(0, 80)}`); break; }
  const p = parseLinkedInJob(html);
  if (!p) { stop('job page: no job text (sign-in wall or changed page)'); break; }
  li.read++;
  m.description = p.description; m.desc_from = 'linkedin page';
  if (p.poster && !m.poster) m.poster = p.poster;
  if (p.reposted) m.reposted = true;
  if (p.posted_ms != null && (!m.date_trusted || /alert email|linkedin search/.test(m.date_source))) Object.assign(m, { date_ms: p.posted_ms, date_source: `linkedin page ("${p.ago}", approximate)`, date_trusted: true });
  if (p.location) Object.assign(m, { location: p.location, ...srcMarket(p.location, /remote/i.test(p.location)) });
  if (p.company && !m.company) m.company = p.company;
}

// score-v22: roles still without text wait for Intake: Apify's details actor reads only the ones chosen for scoring (Role Details)
li.unread_left = merged.filter(m => m.li_link && m.description.length < 300).length;
li.time_s = Math.round((Date.now() - t0) / 1000);
return [{ json: { ...S, merged, li, open_check } }];
