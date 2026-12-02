// SOURCES, step 2 (Batch C, score-v21): every role the sources found, in one shape. Alert emails (each email once), Apify's
// LinkedIn and Indeed results and JSearch. A role is kept only when its title is on your tracks (not excluded, SDR/BDR or
// senior) and its place is not outside your markets. Duplicates are merged: by job ID or link, then by company + title +
// place; a company or board link wins over a job site's, and a LinkedIn link is kept as the LinkedIn Job Link. Then the
// job pages are read: Bayt, Naukrigulf, GulfTalent and Indeed directly (a block stops that site for the run), and each
// JSearch role's own page for its posting date (JSearch's dates are never used). LinkedIn pages are read in the next node.
//@helpers
//@careers
//@sources
const t0 = Date.now();
const P = $('Plan Sources').first().json.plan || {};
const state = P.state || {};
const stats = { emails: 0, emails_new: 0, by_source: {}, kept: {}, dropped: {}, duplicates: 0, pages_read: 0, pages_blocked: [], errors: [] };
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const safeAll = n => { try { return $(n).all().map(i => i.json || {}); } catch (e) { return []; } };
const bodyOf = j => j && j.body !== undefined ? j.body : j;
const okStatus = j => !j.error && (!j.statusCode || j.statusCode < 300);
const emailsSeen = state.emails || {};
const cands = [];

// ---- alert emails ----
const senders = ((SRC.alerts || {}).senders || []).filter(s => s.from || s.from_domain);
const mailOut = safeAll('Read Alert Mail');
const emailIds = [];
const emailCount = {};
(P.mail || []).forEach((m, i) => {
  const j = mailOut[i] || {};
  const s = senders.find(x => x.name === m.sender);
  if (!s) return;
  emailCount[s.name] = 0;
  if (!okStatus(j)) { stats.errors.push(`${s.name} alerts: ${clean(JSON.stringify((bodyOf(j) || {}).error || j.error || j.statusCode)).slice(0, 120)}`); emailCount[s.name] = null; return; }
  const list = (bodyOf(j) || {}).value || [];
  const rx = new RegExp(s.link, 'i');
  for (const e of list) {
    // score-v23: a domain search also finds mail that only mentions the domain: the sender's address must be at it
    const fromAddr = lc((((e.from || {}).emailAddress) || {}).address || '');
    if (s.from_domain && !s.from && !(fromAddr === lc(s.from_domain) || fromAddr.endsWith('@' + lc(s.from_domain)) || fromAddr.endsWith('.' + lc(s.from_domain)))) continue;
    if (s.from_domain && !s.from && Number.isFinite(Date.parse(e.receivedDateTime)) && Date.parse(e.receivedDateTime) < CFG.started_ms - (((SRC.alerts || {}).days) || 3) * 864e5) continue;
    // 19 Nov 2026: "Your job alert ... is now active" (a new alert's first email) lists no jobs: skipped, counted apart
    if (/\bis now active\b|job alert is active/i.test(String(e.subject || ''))) { stats.alert_activations = (stats.alert_activations || 0) + 1; continue; }
    stats.emails++; emailCount[s.name]++;
    if (emailsSeen[e.id]) continue;
    emailIds.push(e.id); stats.emails_new++;
    const src = lc(s.name) === 'linkedin' ? 'li_alert' : lc(s.name) + '_alert';
    const sent = Date.parse(e.receivedDateTime);
    for (const c of alertCards(((e.body || {}).content) || '', rx)) {
      const link = srcCleanLink(c.link), mk = srcMarket(c.location, /remote/i.test(c.location));
      if (src === 'indeed_alert') {   // 19 Nov 2026: Indeed alert roles per country (uk., ae., sa., pk. ... indeed.com)
        const cc = (String(c.link).match(/\/\/([a-z]{2})\.indeed\.com/i) || [])[1];
        const k = { uk: 'UK', gb: 'UK', ae: 'UAE', sa: 'Saudi Arabia', pk: 'Pakistan', qa: 'Qatar', om: 'Oman', ie: 'Ireland', nl: 'Netherlands' }[lc(cc || '')] || (cc ? cc.toUpperCase() : 'other');
        stats.indeed_country = stats.indeed_country || {}; stats.indeed_country[k] = (stats.indeed_country[k] || 0) + 1;
      }
      const ago = c.ago_days;
      cands.push({ source: src, link, title: c.title, company: c.company, location: c.location, ...mk, description: '', salary: c.salary,
        alert: { title: c.title, company: c.company, location: c.location, salary: c.salary, sender: s.name },
        date_ms: ago != null ? Date.parse(new Date(sent - ago * 864e5).toISOString().slice(0, 10) + 'T00:00:00Z') : (src === 'li_alert' && Number.isFinite(sent) ? sent : null),
        date_source: ago != null ? `${s.name} alert email ("${ago} days ago")` : (src === 'li_alert' ? 'LinkedIn alert email date (alerts list jobs from the past day)' : 'none'),
        date_trusted: ago != null || src === 'li_alert' });
    }
  }
});

// ---- Apify: LinkedIn search (alfalfa or curious_coder), Indeed (blackfalcondata or misceres) ----
const apifyOut = safeAll('Run Apify');
const apifyRuns = [];
(P.apify || []).forEach((a, i) => {
  const j = apifyOut[i] || {}, body = bodyOf(j);
  const ok = okStatus(j) && Array.isArray(body);
  const items = ok ? body : [];
  apifyRuns.push({ kind: a.kind, market: a.market || '', label: a.label, ok, n: items.length, error: ok ? '' : clean(JSON.stringify((body || {}).error || j.error || j.statusCode || 'no answer')).slice(0, 160) });
  for (const x of items) {
    if (a.kind === 'li' || a.kind === 'li_fallback' || a.kind === 'li_company') {
      const id = String(x.id || linkedInJobId(x.link || '') || '');
      if (!id) continue;
      // score-v31: the company search keeps only roles at one of the targets it searched for (the keywords also match other text)
      if (a.kind === 'li_company') {
        const cn = normName(clean(x.companyName));
        if (!cn || !(a.companies || []).some(n => { const k = normName(n); return cn === k || cn.startsWith(k + ' ') || k.startsWith(cn + ' '); })) continue;
        apifyRuns[apifyRuns.length - 1].kept = (apifyRuns[apifyRuns.length - 1].kept || 0) + 1;
      }
      const ext = clean(x.applyUrl || '');
      const company_link = ext && !/linkedin\.com/i.test(ext) ? srcCleanLink(ext) : '';
      const rel = srcRelMs(x.postedAgo || x.postedAtRelative || '');
      const posted = rel != null ? rel : srcMs(x.postedAt);
      const handle = handleOf(x.jobPosterProfileUrl || '');
      cands.push({ source: 'apify_li', link: `https://www.linkedin.com/jobs/view/${id}/`, company_link, title: clean(x.title), company: clean(x.companyName), location: clean(x.location),
        ...srcMarket(clean(x.location), /remote/i.test(x.location || '') || /remote/i.test(x.workplaceType || '')), description: clean(x.descriptionText || stripHtml(x.descriptionHtml || '')).slice(0, 6000),
        date_ms: posted, date_source: posted != null ? `linkedin (Apify, "${clean(x.postedAgo || x.postedAtRelative || x.postedAt)}", approximate)` : 'none', date_trusted: posted != null,
        poster: handle && x.jobPosterName ? { handle, name: titleCase(clean(x.jobPosterName)), headline: clean(x.jobPosterTitle || '') } : null,
        salary: [].concat(x.salaryInfo || x.salary || []).filter(Boolean).join(' '), reposted: srcReposted(x) });
    } else if (a.kind === 'indeed') {
      const jk = lc(x.jobKey || ''); if (!jk) continue;
      const ext = clean(x.applyUrl || '');
      const posted = srcMs(x.postedDate);
      cands.push({ source: 'apify_indeed', link: srcCleanLink(/[?&]jk=/i.test(x.canonicalUrl || '') ? x.canonicalUrl : `https://www.indeed.com/viewjob?jk=${jk}`),
        company_link: ext && !/indeed\./i.test(ext) ? srcCleanLink(ext) : '', title: clean(x.title), company: clean(x.company), location: clean(x.locationFormatted || x.location),
        ...srcMarket(clean(x.locationFormatted || x.location), !!x.isRemote), description: clean(x.description || '').slice(0, 6000),
        date_ms: posted, date_source: posted != null ? 'indeed.postedDate (Apify)' : 'none', date_trusted: posted != null, salary: clean(x.salaryText || ''), indeed_market: a.market });
    } else if (a.kind === 'indeed_fallback') {
      const u = clean(x.url || ''), jk = (u.match(/[?&]jk=([a-f0-9]{8,})/i) || [])[1] || lc(x.id || '');
      if (!jk) continue;
      const posted = srcRelMs(x.postedAt || '') ?? (srcAgoDays(x.postedAt || '') != null ? CFG.started_ms - srcAgoDays(x.postedAt) * 864e5 : srcMs(x.postingDateParsed || x.postedAt));
      const ext = clean(x.externalApplyLink || '');
      cands.push({ source: 'apify_indeed', link: `https://www.indeed.com/viewjob?jk=${lc(jk)}`, company_link: ext && !/indeed\./i.test(ext) ? srcCleanLink(ext) : '',
        title: clean(x.positionName || x.title), company: clean(x.company), location: clean(x.location), ...srcMarket(clean(x.location), false),
        description: clean(x.description || '').slice(0, 6000), date_ms: posted, date_source: posted != null ? `indeed ("${clean(x.postedAt)}", Apify fallback)` : 'none', date_trusted: posted != null,
        salary: clean(x.salary || ''), indeed_market: a.market });
    }
  }
});

// ---- JSearch: its dates are never used; the role's own page decides ----
const jsOut = safeAll('JSearch');
const jsRuns = [];
let jsRemaining = null;
(P.jsearch || []).forEach((s, i) => {
  const j = jsOut[i] || {}, body = bodyOf(j) || {};
  const h = j.headers || {};
  const rem = Number(h['x-ratelimit-requests-remaining'] ?? h['X-RateLimit-Requests-Remaining']);
  if (Number.isFinite(rem)) jsRemaining = jsRemaining == null ? rem : Math.min(jsRemaining, rem);
  // /search-v2 answers { data: { jobs: [...] } }; the old /search answered { data: [...] }
  const jobs = Array.isArray(body.data) ? body.data : (body.data && Array.isArray(body.data.jobs)) ? body.data.jobs : null;
  const ok = okStatus(j) && !!jobs;
  jsRuns.push({ market: s.market, title: s.title, country: s.country, ok, n: ok ? jobs.length : 0, error: ok ? '' : clean(JSON.stringify(body.message || body.error || j.error || j.statusCode)).slice(0, 120) });
  for (const x of ok ? jobs : []) {
    const apply = srcCleanLink(x.job_apply_link || '');
    const loc = [x.job_city, x.job_state, x.job_country].filter(Boolean).join(', ') || clean(x.job_location || '');
    cands.push({ source: 'jsearch', link: apply, title: clean(x.job_title), company: clean(x.employer_name), location: loc, ...srcMarket(loc, !!x.job_is_remote),
      description: clean(x.job_description || '').slice(0, 6000), date_ms: null, date_source: 'none (JSearch dates are not used)', date_trusted: false, js_publisher: clean(x.job_publisher || '') });
  }
});

// ---- filter, then merge duplicates ----
for (const c of cands) { bump(stats.by_source, c.source); c.company = coName(c.company); if (c.alert) c.alert.company = coName(c.alert.company); }   // 20 Nov 2026: "Fanspot | فانز سبوت" -> Fanspot
const kept = [];
for (const c of cands) {
  if (!c.link) { bump(stats.dropped, 'no link'); continue; }
  const why = srcDrop(c);
  if (why) { bump(stats.dropped, why); continue; }
  kept.push(c);
}
const rankLink = u => !u ? 9 : boardPostingId(u) ? 0 : /linkedin\.com/i.test(u) ? 4 : /indeed\.|gulftalent\.|naukrigulf\.|bayt\./i.test(u) ? 3 : 1;
const byKey = new Map(), byFuzzy = new Map(), merged = [];
for (const c of kept) {
  const links = [c.link, c.company_link].filter(Boolean);
  const keys = links.map(srcJobKey), fz = srcFuzzy(c);
  let m = keys.map(k => byKey.get(k)).find(Boolean) || byFuzzy.get(fz);
  if (!m) {
    m = { company: c.company, title: c.title, location: c.location, market: c.market, market_note: c.market_note, auth_check: c.auth_check, links: [], found_by: [], description: '', date_ms: null,
      date_source: 'none', date_trusted: false, poster: null, salary: '', alert: null, sources: [] };
    merged.push(m);
  } else stats.duplicates++;
  for (const u of links) if (!m.links.includes(u)) m.links.push(u);
  if (!m.found_by.includes(SRC_LABELS[c.source])) m.found_by.push(SRC_LABELS[c.source]);
  if (!m.sources.includes(c.source)) m.sources.push(c.source);
  if (c.description.length > m.description.length) { m.description = c.description; m.desc_from = c.source; }
  if (c.date_trusted && c.date_ms != null && (!m.date_trusted || c.date_ms < m.date_ms)) Object.assign(m, { date_ms: c.date_ms, date_source: c.date_source, date_trusted: true });
  if (!m.poster && c.poster) m.poster = c.poster;
  if (!m.salary && c.salary) m.salary = c.salary;
  if (c.reposted) m.reposted = true;
  if (!m.alert && c.alert) m.alert = c.alert;
  if (!m.market && c.market) Object.assign(m, { market: c.market, market_note: c.market_note, auth_check: c.auth_check, location: c.location });
  if (c.source === 'jsearch') m.js = true;
  if (c.indeed_market) m.indeed_market = c.indeed_market;
  for (const k of keys) byKey.set(k, m);
  byFuzzy.set(fz, m);
}
for (const m of merged) {
  m.links.sort((a, b) => rankLink(a) - rankLink(b));
  m.link = m.links[0];
  m.li_link = m.links.find(u => /linkedin\.com\/jobs\/view/i.test(u)) || '';
  m.key = srcJobKey(m.link);
  for (const s of m.sources) bump(stats.kept, s);
}

// ---- job pages: Bayt, Naukrigulf, GulfTalent, Indeed (alerts), and each JSearch role's own page (its date) ----
const get = careersGet(o => this.helpers.httpRequest(o));
const blockedHosts = new Set();
let pages = 0;
const maxPages = (SRC.alerts || {}).max_pages || 0;
for (const m of merged) {
  if (Date.now() - t0 > 200000 || pages >= maxPages) break;
  const site = rankLink(m.link) === 3 || (m.js && rankLink(m.link) === 1);
  if (!site || (m.description.length > 300 && !m.js) || boardPostingId(m.link)) continue;
  const host = hostOf(m.link);
  if (blockedHosts.has(host)) continue;
  pages++;
  try {
    const html = String(await get(m.link, { text: true }));
    stats.pages_read++;
    const jp = csJsonLd(html);
    if (jp) {
      const p = csFromLd(jp, { platform: host.split('.').slice(-2, -1)[0], title: m.title, location: m.location });
      if ((p.description || '').length > m.description.length) { m.description = p.description; m.desc_from = 'page'; }
      if (p.posted_ms != null) Object.assign(m, { date_ms: p.posted_ms, date_source: p.date_source, date_trusted: true });
      if (p.location && !m.location) Object.assign(m, { location: p.location, ...srcMarket(p.location, p.remote) });
    } else if (m.js) Object.assign(m, { date_ms: null, date_source: 'none (JSearch role; its page shows no posting date)', date_trusted: false });
  } catch (e) {
    const msg = String(e.message || e);
    if (msg.startsWith(CS_BLOCKED)) { blockedHosts.add(host); stats.pages_blocked.push(host); } else stats.errors.push(clean(msg).slice(0, 100));
  }
}
stats.page_time_s = Math.round((Date.now() - t0) / 1000);
return [{ json: { merged, emailIds, emailCount, apifyRuns, jsRuns, jsRemaining, stats } }];
