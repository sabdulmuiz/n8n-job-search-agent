// FIND ROLES, step 2: parse job-board JSON (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Pinpoint) into one
// list of postings, add your Job Links and the roles found by discovery.
// People named in a posting (recruiter names, linkedin.com/in links) are kept with it.
// Dedupe on ATS job ID or canonical URL. Record the posted date AND the field it came from.
//@helpers
//@careers
const c = $('Auto-fill Results').first().json;
const reqs = $('Build Job Requests').all();
const postings = [];
const seen = new Set();
const notes = [];
const add = (p, rawHtml) => {
  // 21 Nov 2026: a Google redirect link is followed to its real link; an opaque one (google.com/goto?url=<token>) is never a posting
  const gr = googleRedirect(p.url); if (gr === '') { notes.push('a Google redirect link with no real address was not read'); return; }
  if (gr) { p.url = gr; if (googleRedirect(p.apply_url) !== null) p.apply_url = gr; }
  if (/^https?:\/\//i.test(clean(p.title))) p.title = '(title not found)';
  const k1 = p.job_id, k2 = canonUrl(p.url);
  if (seen.has(k1) || (k2 && seen.has(k2))) return;
  seen.add(k1); if (k2) seen.add(k2);
  // score-v32: one clean-up for every board's title, text and pay (entities, mojibake, odd spaces, dashes)
  p.title = clean(fixText(p.title)); p.description = fixText(p.description || ''); p.location = clean(fixText(p.location)); p.salary = clean(fixText(p.salary || ''));
  p.named = postingContacts(p.description, rawHtml);
  postings.push(p);
};
const ms = v => { if (v == null || v === '') return null; const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? t : null; };
let boardsFound = 0;
let autofillBoardOk = '', autofillBoardWhy = '', guessedBoardOk = '';
// a board's postings name the company (a shared or guessed slug can belong to someone else)
const namesCompany = raw => {
  const txt = lc(typeof raw === 'string' ? raw : JSON.stringify(raw));
  const cn = lc(c.company).replace(/[^a-z0-9]/g, '');
  return txt.includes(lc(c.company)) || (cn.length >= 4 && txt.replace(/[^a-z0-9]/g, '').includes(cn));
};
const boardsOk = [];
const PUBLIC = { greenhouse: 'https://boards.greenhouse.io/', lever: 'https://jobs.lever.co/', ashby: 'https://jobs.ashbyhq.com/', workable: 'https://apply.workable.com/', smartrecruiters: 'https://careers.smartrecruiters.com/' };

const pages = [];
let boardName = '', boardAbout = '';
$input.all().forEach((it, i) => {
  const r = (reqs[i] && reqs[i].json) || {};
  if (r.kind === 'careers') return;   // read below with the careers-site readers
  if (!r.url) { notes.push(r.how || 'no ATS'); return; }
  const raw = it.json && it.json.data;
  if (r.kind === 'page' || r.kind === 'linkedin') { pages.push({ r, raw: (it.json && it.json.error) ? null : raw }); return; }
  if (it.json && it.json.error || raw == null) { notes.push(`${r.ats}/${r.slug}: not found`); return; }
  let d;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { notes.push(`${r.ats}/${r.slug}: not JSON`); return; }
  const before = boardsFound;
  // a board found by auto-fill is kept only if its postings name the company (a shared slug can be someone else)
  if (r.how === 'auto-fill') {
    if (!namesCompany(raw)) {
      autofillBoardWhy = `the job board found (${r.ats}/${r.slug}) does not name ${c.company} in its postings`;
      notes.push(`${r.ats}/${r.slug}: found by auto-fill, but its postings do not name the company (not used)`);
      return;
    }
    autofillBoardOk = r.ats === 'pinpoint' ? `https://${r.slug}.pinpointhq.com` : PUBLIC[r.ats] ? PUBLIC[r.ats] + r.slug : '';
  }
  try {
    // a guessed board that lists jobs naming the company can fill an empty Careers Page (before an own-site page)
    if (r.how === 'guessed slug' && !guessedBoardOk && namesCompany(raw)
      && ((Array.isArray(d.jobs) && d.jobs.length) || (Array.isArray(d) && d.length) || (Array.isArray(d.content) && d.content.length) || (Array.isArray(d.data) && d.data.length)))
      guessedBoardOk = r.ats === 'pinpoint' ? `https://${r.slug}.pinpointhq.com` : PUBLIC[r.ats] ? PUBLIC[r.ats] + r.slug : '';
    // a board read from a link you gave (not a guessed name) can fill an empty Careers Page
    if (r.how !== 'guessed slug' && (Array.isArray(d.jobs) || Array.isArray(d) || Array.isArray(d.content) || Array.isArray(d.data)))
      boardsOk.push(r.ats === 'pinpoint' ? `https://${r.slug}.pinpointhq.com` : PUBLIC[r.ats] ? PUBLIC[r.ats] + r.slug : '');
    // the board's own company name and description (score-v10: discovery's new rows use them)
    if (!boardName) boardName = clean(r.ats === 'greenhouse' ? ((d.jobs || [])[0] || {}).company_name : r.ats === 'workable' ? d.name : '');
    if (!boardAbout && r.ats === 'workable') boardAbout = stripHtml(d.description || '').slice(0, 2000);
    if (r.ats === 'greenhouse' && Array.isArray(d.jobs)) {
      boardsFound++;
      d.jobs.forEach(j => {
        const fp = ms(j.first_published), up = ms(j.updated_at);
        add({ job_id: `greenhouse:${r.slug}:${j.id}`, ats: 'greenhouse', title: clean(j.title), url: j.absolute_url || '',
          location: clean(j.location && j.location.name), remote: false,
          posted_ms: fp != null ? fp : up, date_source: fp != null ? 'greenhouse.first_published' : (up != null ? 'greenhouse.updated_at (updated, not posted)' : 'none'),
          date_trusted: fp != null, description: stripHtml(j.content).slice(0, 6000), source: `greenhouse (${r.how})` }, j.content);
      });
    } else if (r.ats === 'lever' && Array.isArray(d)) {
      boardsFound++;
      d.forEach(j => {
        const cr = ms(j.createdAt);
        const cat = j.categories || {};
        const locs = [cat.location].concat(cat.allLocations || []).filter(Boolean).join('; ');
        const lists = (j.lists || []).map(l => (l.text || '') + ': ' + stripHtml(l.content)).join(' ');
        add({ job_id: `lever:${r.slug}:${j.id}`, ats: 'lever', title: clean(j.text), url: j.hostedUrl || '',
          location: clean(locs), remote: lc(j.workplaceType) === 'remote',
          posted_ms: cr, date_source: cr != null ? 'lever.createdAt' : 'none', date_trusted: cr != null,
          description: clean([j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join(' ')).slice(0, 6000), source: `lever (${r.how})`,
          salary: j.salaryRange && j.salaryRange.min ? clean(`${j.salaryRange.currency || ''} ${j.salaryRange.min}-${j.salaryRange.max || ''} ${lc(j.salaryRange.interval || '').replace(/-/g, ' ')}`) : '' },
          [j.description, ...(j.lists || []).map(l => l.content), j.additional].join(' '));
      });
    } else if (r.ats === 'ashby' && Array.isArray(d.jobs)) {
      boardsFound++;
      d.jobs.filter(j => j.isListed !== false).forEach(j => {
        const pub = ms(j.publishedAt);
        const locs = [j.location].concat((j.secondaryLocations || []).map(s => s.location)).filter(Boolean).join('; ');
        add({ job_id: `ashby:${r.slug}:${j.id}`, ats: 'ashby', title: clean(j.title), url: j.jobUrl || j.applyUrl || '',
          location: clean(locs), remote: j.isRemote === true || lc(j.workplaceType) === 'remote',
          posted_ms: pub, date_source: pub != null ? 'ashby.publishedAt' : 'none', date_trusted: pub != null,
          description: clean(j.descriptionPlain || stripHtml(j.descriptionHtml)).slice(0, 6000), source: `ashby (${r.how})`,
          salary: clean((j.compensation && (j.compensation.compensationTierSummary || j.compensation.scrapeableCompensationSalarySummary)) || '').slice(0, 80) }, j.descriptionHtml);
      });
    } else if (r.ats === 'workable' && Array.isArray(d.jobs)) {
      // not tested against a live Workable board: fields read defensively
      boardsFound++;
      d.jobs.forEach(j => {
        const pub = ms(j.published_on || j.created_at);
        const locs = [[j.city, j.state, j.country].filter(Boolean).join(', ')].concat((j.locations || []).map(l => [l.city, l.region, l.country].filter(Boolean).join(', '))).filter(Boolean).join('; ');
        add({ job_id: `workable:${r.slug}:${j.shortcode || j.code || j.id}`, ats: 'workable', title: clean(j.title), url: j.url || j.shortlink || j.application_url || '',
          location: clean(locs), remote: j.telecommuting === true,
          posted_ms: pub, date_source: j.published_on ? 'workable.published_on' : (j.created_at ? 'workable.created_at' : 'none'), date_trusted: pub != null,
          description: stripHtml(j.description || '').slice(0, 6000), source: `workable (${r.how})` }, j.description);
      });
    } else if (r.ats === 'smartrecruiters' && Array.isArray(d.content)) {
      boardsFound++;
      d.content.forEach(j => {
        const rel = ms(j.releasedDate);
        const L = j.location || {};
        add({ job_id: `smartrecruiters:${r.slug}:${j.id}`, ats: 'smartrecruiters', title: clean(j.name),
          url: `https://jobs.smartrecruiters.com/${encodeURIComponent((j.company && j.company.identifier) || r.slug)}/${j.id}`,
          location: clean(L.fullLocation || [L.city, L.region, L.country].filter(Boolean).join(', ')), remote: L.remote === true,
          posted_ms: rel, date_source: rel != null ? 'smartrecruiters.releasedDate' : 'none', date_trusted: rel != null,
          description: '', detail_url: `${CFG.endpoints.smartrecruiters}/${encodeURIComponent(r.slug)}/postings/${j.id}`, detail_kind: 'smartrecruiters',
          source: `smartrecruiters (${r.how})` });
      });
    } else if (r.ats === 'pinpoint' && Array.isArray(d.data)) {
      const pinSeen = (() => { try { return $('Board Check').first().json.pinpoint_seen || {}; } catch (e) { return {}; } })();
      // Pinpoint's public feed has no posting date: a posting counts as fresh the first time the agent sees it
      // (Filter Postings drops it once its link is in Pipeline or Holds)
      boardsFound++;
      d.data.forEach(j => {
        const L = j.location || {};
        // "Remote/Serbia" means remote from within Serbia: read it as Serbia, not as the Remote market
        const within = (String(L.name || '').match(/^\s*remote\s*\/\s*(.+)$/i) || [])[1];
        const loc = [...new Set([L.city, L.province, within || L.name].map(x => clean(x)).filter(x => /\p{L}/u.test(x)))].join(', ');
        // fully remote but listed with a city outside my markets: scored, with a note to check it is open to you
        const city = /\p{L}/u.test(clean(L.city)) ? clean(L.city) : '';
        const remoteCity = lc(j.workplace_type) === 'remote' && !within && city && !marketOfLocation([city, L.province].join(', '), false);
        const uuid = (String(j.path || j.url || '').match(/postings\/([0-9a-f-]{20,})/i) || [])[1];
        const parts = [[j.description_header, j.description], [j.key_responsibilities_header, j.key_responsibilities], [j.skills_knowledge_expertise_header, j.skills_knowledge_expertise]]
          .filter(([, html]) => html).map(([h, html]) => (h ? clean(h) + ': ' : '') + stripHtml(html));
        const num = v => (v == null || v === '' ? '' : Number(v).toLocaleString('en-US'));
        const pay = j.compensation_visible === true && (j.compensation_minimum != null || j.compensation_maximum != null)
          ? clean(`${j.compensation_currency || ''} ${[num(j.compensation_minimum), num(j.compensation_maximum)].filter(Boolean).join('-')}${j.compensation_frequency ? ' per ' + j.compensation_frequency : ''}`) : '';
        add({ job_id: `pinpoint:${r.slug}:${lc(uuid || j.id)}`, ats: 'pinpoint', title: clean(j.title), url: j.url || '',
          location: loc, remote: lc(j.workplace_type) === 'remote' && !within,
          ...(() => { const f = pinSeen[`pinpoint:${r.slug}:${lc(uuid || j.id)}`];   // B7: the day a board check first saw it
            return f ? { posted_ms: Date.parse(f + 'T00:00:00Z'), date_source: `first seen by the daily board check (${f})`, date_trusted: true }
              : { posted_ms: CFG.started_ms, date_source: 'first seen by the agent', date_trusted: !!CFG.trust_first_seen_dates }; })(), first_seen: true,
          description: clean(parts.join(' ')).slice(0, 6000), source: `pinpoint (${r.how})`, salary: pay,
          location_note: remoteCity ? `Remote, listed with city ${city}: check that it's open to you.` : '' },
          [j.description, j.key_responsibilities, j.skills_knowledge_expertise].join(' '));
      });
    } else notes.push(`${r.ats}/${r.slug}: unexpected shape`);
  } catch (e) { notes.push(`${r.ats}/${r.slug}: parse error`); }
  // a guessed board name that lists no jobs is not a board (SmartRecruiters answers any name with an empty list);
  // not counting it lets the Google search of the company's own careers site run
  const listed = [d && d.jobs, d, d && d.content, d && d.data].find(Array.isArray);
  if (r.how === 'guessed slug' && boardsFound > before && listed && listed.length === 0) { boardsFound = before; notes.push(`${r.ats}/${r.slug}: no jobs listed`); }
});

// ---- score-v20: the company's own careers site (Workday, Oracle, SuccessFactors, Phenom, Eightfold, iCIMS, Teamtailor,
// Avature, amazon.jobs, Radancy and sites with schema.org job data). Job pages are read only for titles on your tracks,
// in or near your markets and not too old (max_details); a site that blocks the agent is left to Google this run and
// marked "Google only" in Target Companies.
const careers_status = [];
for (const r of reqs.map(x => x.json || {}).filter(r => r.kind === 'careers' && r.site)) {
  const get = careersGet(o => this.helpers.httpRequest(o));
  const on = t => !!t && !!titleTrack(t, c.tracks, c.sector || '') && !excludedTitle(lc(t));
  const want = p => on(p.title || p.link_words) && marketInfo(p.location, p.remote).market !== 'Other' && (p.posted_ms == null || daysAgo(p.posted_ms) <= CFG.freshness_days + 1);
  const res = await readCareers(r.site, get, { want });
  // score-v20: still no date after the job page: the day the daily board check first saw it (never a baseline posting)
  const seenDay = (() => { try { return $('Board Check').first().json.pinpoint_seen || {}; } catch (e) { return {}; } })();
  for (const p of res.postings || []) { const f = p.posted_ms == null && seenDay[`${r.site.platform}:${r.site.board}:${lc(p.id)}`];
    if (f) Object.assign(p, { posted_ms: Date.parse(f + 'T00:00:00Z'), date_source: `first seen by the daily board check (${f})`, date_trusted: true, first_seen: true }); }
  careers_status.push({ platform: r.site.platform, board: r.site.board, status: res.status, note: res.note, requests: get.stats.requests });
  notes.push(res.note);
  if (res.status !== 'ok') continue;
  boardsFound++;
  let unread = 0;
  for (const p of res.postings) {
    if (!p.title) continue;   // an own-site link whose job page was not read (not on your tracks, or over max_details)
    // a matching role whose job page was not read (over max_details) is left for the next run rather than scored on its title
    if (want(p) && !p.detail_read && !p.has_detail && clean(p.description).length < 200) { unread++; continue; }
    add({ job_id: `${r.site.platform}:${r.site.board}:${p.id}`, ats: r.site.platform, title: p.title, url: p.url, location: p.location, remote: !!p.remote,
      posted_ms: p.posted_ms, date_source: p.date_source, date_trusted: p.date_trusted, ...(p.first_seen ? { first_seen: true } : {}), description: clean(p.description || '').slice(0, 6000),
      salary: p.salary || '', source: `${r.site.platform} (${r.how})` }, p.raw || '');
  }
  if (unread) notes.push(`${r.site.platform}/${r.site.board}: ${unread} more matching roles than max_details; read next run`);
}

// ---- your Job Links ----
const holds = [];
const pinnedIds = new Set();
const pin = (p, link, via) => { p.pinned = true; p.apply_url = p.url; p.url = link; p.found_via = via; pinnedIds.add(p.job_id); };
const atsIdOf = boardPostingId;   // helpers
const linkedin_links = [];
let liCompany = '';
for (const link of c.job_links || []) {
  if (isLinkedInJob(link)) { if (!(CFG.read_linkedin_pages && linkedInJobId(link))) linkedin_links.push(link); continue; }
  const id = atsIdOf(link);
  if (id) {
    const p = postings.find(x => x.ats === id[0] && String(x.job_id).split(':').pop().toLowerCase() === id[1]);
    if (p) pin(p, link, `your Job Link (${id[0]})`);
    else holds.push(holdRow(c.company, '', 'find roles', `Your Job Link is not on the company's public ${id[0]} board (closed, unlisted or a different board name).`, c.domain, link));
  }
}
const lookups = [];   // links whose page could not be read: Google's copy is used instead
// company-site and job-board Job Links: read schema.org JobPosting data (what Google for Jobs uses); else the page text
for (const { r, raw } of pages) {
  const html = typeof raw === 'string' ? raw : (raw ? JSON.stringify(raw) : '');
  if (r.kind === 'linkedin') {
    // logged-out LinkedIn job page; a sign-in wall or error falls back to Google's copy
    const li = html ? parseLinkedInJob(html) : null;
    if (!li) { linkedin_links.push(r.link); continue; }
    // Company LinkedIn Name: the name this page shows, when it is this company (as for discovered LinkedIn pages)
    { const a = lc(li.company || '').replace(/[^a-z0-9]+/g, ''), b = lc(c.company || '').replace(/[^a-z0-9]+/g, ''); if (a && b && (a.includes(b) || b.includes(a)) && !liCompany) liCompany = li.company; }
    const named = postingContacts(li.description, li.descHtml);
    if (li.poster && !named.handles.includes(li.poster.handle)) named.handles.unshift(li.poster.handle);
    const nt = lc(li.title).replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const match = postings.find(p => !p.pinned && nt.length > 5 && lc(p.title).replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim() === nt);
    if (match) {   // same role on the company's own board: keep its real date, add LinkedIn's poster
      pin(match, r.link, `your Job Link (LinkedIn page), matched on ${match.ats}`);
      match.poster = li.poster; match.named = { handles: [...new Set([...named.handles, ...((match.named || {}).handles || [])])], names: (match.named || {}).names || named.names };
      continue;
    }
    add({ job_id: 'linkedin:' + linkedInJobId(r.link), ats: 'linkedin', title: li.title, url: r.link, location: li.location, remote: /remote/i.test(li.location),
      posted_ms: li.posted_ms, date_source: li.posted_ms != null ? `linkedin page ("${li.ago}", approximate)` : 'none', date_trusted: li.posted_ms != null, reposted: !!li.reposted,
      description: li.description, source: 'linkedin page' });
    const p = postings[postings.length - 1];
    p.named = named; p.poster = li.poster;
    pin(p, r.link, 'your Job Link (LinkedIn page)');
    continue;
  }
  if (!html) { lookups.push({ link: r.link, why: 'page could not be read' }); continue; }
  let jp = null;
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1].trim());
      const list = [].concat(j, j['@graph'] || []).flat();
      jp = list.find(x => x && [].concat(x['@type']).includes('JobPosting')) || jp;
    } catch (e) {}
    if (jp) break;
  }
  const titleTag = clean(stripHtml((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ''));
  const ogTitle = clean((html.match(/property=["']og:title["'][^>]*content=["']([^"']+)/i) || [])[1] || '');
  let p;
  if (jp) {
    const locs = [].concat(jp.jobLocation || []).map(l => { const a = (l && l.address) || {}; return [a.addressLocality, a.addressRegion, typeof a.addressCountry === 'object' ? a.addressCountry.name : a.addressCountry].filter(Boolean).join(', '); });
    const remote = /telecommute/i.test(String(jp.jobLocationType || ''));
    const reqLocs = [].concat(jp.applicantLocationRequirements || []).map(x => (x && x.name) || '').filter(Boolean);
    const posted = ms(jp.datePosted);
    p = { job_id: 'page:' + canonUrl(r.link), ats: 'page', title: clean(jp.title || ogTitle || titleTag), url: r.link,
      location: clean([...locs, ...reqLocs, remote ? 'Remote' : ''].filter(Boolean).join('; ')), remote,
      posted_ms: posted, date_source: posted != null ? 'page.datePosted (schema.org)' : 'none', date_trusted: posted != null,
      description: stripHtml(jp.description).slice(0, 6000), source: 'your job link (page)' };
  } else {
    const body = stripHtml((html.match(/<body[\s\S]*<\/body>/i) || [html])[0]);
    p = { job_id: 'page:' + canonUrl(r.link), ats: 'page', title: ogTitle || titleTag || '(title not found)', url: r.link, location: '', remote: false,
      posted_ms: null, date_source: 'none', date_trusted: false, description: body.slice(0, 6000), source: 'your job link (page text)' };
  }
  if (p.description.length < 200) { lookups.push({ link: r.link, why: 'page has almost no readable text' }); continue; }
  add(p, html); pin(postings[postings.length - 1], r.link, jp ? 'your Job Link (page data)' : 'your Job Link (page text)');
}

// ---- roles found by discovery: matched to the company's own board when the title is there ----
const normTitle = t => lc(t).replace(/\(.*?\)|[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
for (const dpost of c.discovered || []) {
  const nt = normTitle(dpost.title);
  const bid = boardPostingId(dpost.link);   // a role found on a public board: the board's own posting decides (date, text)
  const idOf = p => p.ats === bid[0] && String(p.job_id).split(':').pop().toLowerCase() === bid[1];
  // a second link to a job already matched (".../j/ID/" and ".../j/ID/apply/") adds nothing (score-v10)
  if (bid && postings.some(p => p.discovered && idOf(p))) continue;
  // score-v11: a role that is already your Job Link, or already in Pipeline, is the same job: no "no longer lists it" hold
  if (bid && postings.some(p => p.pinned && idOf(p))) continue;
  const tracked = new Set(c.tracked_links || []);
  if (tracked.has(canonUrl(dpost.link)) || (bid && [...tracked].some(u => { const b = boardPostingId(u); return b && b[0] === bid[0] && lc(b[1]) === bid[1]; }))) continue;
  const byId = bid && postings.find(p => !p.pinned && !p.discovered && idOf(p));
  // a board link with a job ID is matched by that ID only: a title match could be a different job (score-v10)
  // score-v23: the same title first; then a title that contains the other, in the role's own market first ("Deal Desk Analyst -
  // Dublin" is not the Singapore "Deal Desk Analyst")
  const free = p => !p.pinned && !p.discovered && nt.length > 5;
  const dMarket = dpost.market || marketInfo(dpost.location || '', false).market || '';
  const partial = postings.filter(p => free(p) && (normTitle(p.title).includes(nt) || nt.includes(normTitle(p.title))));
  const match = byId || bid ? byId : postings.find(p => free(p) && normTitle(p.title) === nt)
    || partial.find(p => dMarket && marketInfo(p.location, p.remote).market === dMarket) || (dMarket ? null : partial[0]) || null;
  // Batch C (score-v21): a role the job sources found on LinkedIn that is also on the company's board or careers site keeps the
  // company's link as its Job Link; the LinkedIn link, its poster and its text go with it (every filter reads both texts)
  const liLink = dpost.li_link || (/linkedin\.com\/jobs\/view/i.test(dpost.link) ? dpost.link : '');
  if (match && dpost.from_source) {
    match.discovered = true; match.found_by = dpost.found_by;
    if (dpost.reposted) match.reposted = true;
    match.found_via = `${dpost.found_by}, matched on ${match.ats}${byId ? ' by job ID' : ''}`;
    if (liLink) {
      match.li_link = liLink;
      if (dpost.poster && !match.poster) match.poster = dpost.poster;
      if (/linkedin/i.test(dpost.found_by) && (dpost.description || '').length > 200 && !String(match.description || '').includes(dpost.description.slice(0, 80)))
        match.description = (String(match.description || '') + '\n\nLinkedIn posting: ' + dpost.description).slice(0, 9000);
    }
    continue;
  }
  if (match) { match.discovered = true; match.apply_url = match.url; match.url = dpost.link; match.found_via = `discovery (${dpost.board}), matched on ${match.ats}${byId ? ' by job ID' : ''}`; continue; }
  if (bid) { holds.push(holdRow(c.company, dpost.title, 'find roles', `Found by discovery on ${bid[0]}, but the company's public board no longer lists it (closed, or a different board name). Google's date is not used.`, c.domain, dpost.link)); continue; }
  // Batch C: a source role with its text (read from its page, Apify or the alert email): no Google snippet, no second read
  if (dpost.from_source && ((dpost.description || '').length >= 200 || dpost.alert_only)) {
    const n0 = postings.length;
    add({ job_id: 'src:' + canonUrl(dpost.link), ats: 'source', title: dpost.title, url: dpost.link, apply_url: dpost.link, location: dpost.location, remote: /remote/i.test(dpost.location || ''),
      posted_ms: dpost.date_ms, date_source: dpost.date_source || 'none', date_trusted: !!dpost.date_trusted && dpost.date_ms != null,
      description: clean(dpost.description).slice(0, 6000), discovered: true, found_via: dpost.found_by, found_by: dpost.found_by, li_link: liLink, salary: dpost.salary || '',
      source_note: dpost.alert_only ? 'Details from alert email (the posting could not be read): open it before applying.' : '', source: 'sources', reposted: !!dpost.reposted });
    const p = postings.length > n0 ? postings[postings.length - 1] : null;
    if (p && dpost.poster) { p.poster = dpost.poster; if (!p.named.handles.includes(dpost.poster.handle)) p.named.handles.unshift(dpost.poster.handle); }
    continue;
  }
  const liId = /linkedin\.com/i.test(dpost.link) ? linkedInJobId(dpost.link) : '';
  const blocked = /indeed\./i.test(dpost.link) || (/linkedin\.com/i.test(dpost.link) && !(CFG.read_linkedin_pages && liId));
  add({ job_id: 'disc:' + canonUrl(dpost.link), ats: 'discovery', title: dpost.title, url: dpost.link, apply_url: dpost.link,
    location: dpost.location, remote: /remote/i.test(dpost.location || ''),
    posted_ms: dpost.date_ms, date_source: dpost.date_ms != null ? 'google.result_date (search index date)' : 'none', date_trusted: dpost.date_ms != null && CFG.trust_search_result_dates,
    description: clean(dpost.snippet), snippet_only: true, discovered: true, found_via: `discovery (${dpost.board}, Google snippet)`,
    detail_url: blocked ? '' : (liId ? `${CFG.endpoints.linkedin_jobs}/${liId}/` : dpost.link), detail_kind: blocked ? '' : (liId ? 'linkedin' : 'page'), source: 'discovery' });
}

// ---- Google (Serper) searches: LinkedIn Job Links, unreadable pages, and the fallback when no public board answered ----
const job_searches = [];
for (const lk of lookups) {
  const host = hostOf(lk.link);
  const q2 = (lk.link.match(/[?&](?:jk|jobid|job_id|id|vjk)=([A-Za-z0-9_-]{5,})/i) || [])[1]
    || String(lk.link).split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop();
  job_searches.push({ purpose: 'link_lookup', link: lk.link, job_id: q2, why: lk.why, body: { q: `site:${host} inurl:${q2}`, num: 10 } });
}
for (const link of linkedin_links) {
  const id = linkedInJobId(link);
  if (!id) { holds.push(holdRow(c.company, '', 'find roles', 'LinkedIn Job Link has no job ID. Use the link from "Share > Copy link".', c.domain, link)); continue; }
  job_searches.push({ purpose: 'linkedin_job', link, job_id: id, body: { q: `site:linkedin.com/jobs/view inurl:${id}`, num: 10 } });
}
const tracks = c.tracks;
// up to 8 keywords, taken in turn from each of the company's tracks (so every track is in the one search)
const pools = tracks.map(t => CFG.tracks[t].filter(w => w.length > 3)), picked = [];
for (let i = 0; picked.length < 8 && pools.some(p => p[i]); i++) for (const p of pools) if (p[i] && picked.length < 8) picked.push(p[i]);
const words = picked.map(w => `"${w}"`).join(' OR ');
const host = c.careers_page ? hostOf(c.careers_page) : '';
if (boardsFound === 0 && !c.pinned_only && c.source !== 'discovery') {
  // site: search only on the company's own careers site; never on LinkedIn or a shared job board
  const q = host && !ATS_OR_SOCIAL.test(host) ? `site:${host} (${words})` : `"${c.company}" (${words}) (job OR careers OR vacancy) -site:linkedin.com`;
  // num 10: Serper's free plan refuses larger pages ("Query pattern not allowed for free accounts")
  job_searches.push({ purpose: 'fallback', body: { q, gl: (CFG.markets[c.market] || {}).gl || 'us', num: 10, tbs: 'qdr:m' } });
}
const { _intake, ...company } = c;
return [{ json: { ...company, ...(liCompany ? { li_company: liCompany } : {}), careers_status, board_name: boardName, board_about: boardAbout, postings, ats_notes: notes, boards_found: boardsFound, board_pages: boardsOk.filter(Boolean), autofill_board_ok: autofillBoardOk, autofill_board_why: autofillBoardWhy, guessed_board_ok: guessedBoardOk, need_serper: job_searches.length > 0,
  job_searches, holds, stats: { serper_searches: c.autofill && c.autofill.tried ? 1 : 0, llm_calls: 0 } } }];
