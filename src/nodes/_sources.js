// ---- job sources (Batch C, score-v21): alert emails, Apify, JSearch, LinkedIn's public search ----
// Shared by the source nodes (Plan Sources ... Sources Done). Every role found becomes a "candidate" in one shape:
// { source, found_by, link, li_link, job_key, title, company, location, market, description, date_ms, date_source,
//   date_trusted, poster, salary, notes }. Code decides everything: tracks, markets, dates and duplicates.
const SRC = CFG.sources || {};
const SRC_LABELS = { li_alert: 'LinkedIn alert', indeed_alert: 'Indeed alert', gulftalent_alert: 'GulfTalent alert', naukrigulf_alert: 'Naukrigulf alert',
  bayt_alert: 'Bayt alert', apify_li: 'Apify LinkedIn', apify_indeed: 'Apify Indeed', jsearch: 'JSearch', li_search: 'LinkedIn search' };
const srcEnt = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// Outlook wraps links (Safe Links): the real link is its url= parameter
const srcUnwrap = u => { u = srcEnt(u).trim(); const s = u.match(/safelinks\.protection\.outlook\.com\/?\?(?:[^#]*&)?url=([^&]+)/i); if (s) { try { u = decodeURIComponent(s[1]); } catch (e) {} }
  const g = googleRedirect(u); return g === null ? u : g; };   // 21 Nov 2026: a Google redirect gives its real link, or '' (never a posting)
// a job link without sign-in tokens or tracking: GulfTalent's jwt (a sign-in token) is never kept
const srcCleanLink = u => {
  u = srcUnwrap(u);
  const li = linkedInJobId(u);
  if (/linkedin\.com/i.test(u) && li) return `https://www.linkedin.com/jobs/view/${li}/`;
  const jk = (u.match(/[?&](?:jk|vjk)=([a-f0-9]{8,})/i) || [])[1];
  if (/indeed\./i.test(u) && jk) { const cc = (u.match(/^https?:\/\/([a-z]{2})\.indeed\.com/i) || [])[1]; return `https://${cc ? lc(cc) : 'www'}.indeed.com/viewjob?jk=${lc(jk)}`; }
  if (/gulftalent\.com|naukrigulf\.com|bayt\.com/i.test(u)) return u.split(/[?#]/)[0];
  return cleanLink(u).replace(/([?&])(jwt|token|auth|sig|signature|session)=[^&#]*/gi, '$1').replace(/[?&]+$/, '');
};
// one key per posting: a board job ID, a LinkedIn or Indeed job ID, else the clean link
const srcJobKey = u => {
  const b = boardPostingId(u); if (b) return b.join(':').toLowerCase();
  const li = /linkedin\.com/i.test(u) ? linkedInJobId(u) : ''; if (li) return 'linkedin:' + li;
  const jk = /indeed\./i.test(u) ? (String(u).match(/[?&](?:jk|vjk)=([a-f0-9]{8,})/i) || [])[1] : ''; if (jk) return 'indeed:' + lc(jk);
  const id = (String(u).match(/(?:gulftalent\.com\/.*-|naukrigulf\.com\/.*-jid-|bayt\.com\/.*-)(\d{4,})/i) || [])[1];
  if (id) return hostOf(u).split('.').slice(-2, -1)[0] + ':' + id;
  return canonUrl(u);
};
// company + title + place: the same job on two sites
const srcNorm = t => lc(t).replace(/\(.*?\)|[^\p{L}\p{N}& ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const srcFuzzy = c => [normName(c.company), srcNorm(c.title), srcNorm(String(c.location || '').split(/[,;|]/)[0])].join('|');
// "3 days ago", "just posted", "30+ days ago" -> days
const srcAgoDays = s => { s = lc(s); if (/just posted|today|hours? ago|minutes? ago|new\b/.test(s)) return 0; if (/yesterday/.test(s)) return 1;
  const m = s.match(/(\d+)\+?\s*(day|week|month)s?\s+ago/); return m ? Number(m[1]) * { day: 1, week: 7, month: 30 }[m[2]] : null; };
const srcRelMs = s => { const m = lc(s).match(/(\d+)\s+(minute|hour|day|week|month)s?\s+ago/); return m ? CFG.started_ms - Number(m[1]) * { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6 }[m[2]] : null; };
const srcMs = v => { if (v == null || v === '') return null; if (typeof v === 'number') return v < 1e11 ? v * 1000 : v; const t = Date.parse(String(v)); return Number.isFinite(t) ? t : null; };

// one alert email -> its job cards. Job links are marked, the rest becomes lines; a card is the lines after its link
// (a link repeated around one card counts once). Each site writes title, company and place in that order; LinkedIn
// writes "Company · Place" on one line.
const ALERT_NOISE = /^(easy apply|easily apply|actively recruiting|promoted|new|apply now|view job|view all.*|see all jobs.*|urgently hiring|be an early applicant|responsive employer|hiring multiple candidates|\d+\+? (connections?|school alumni|alumni|applicants?)( .*)?|\d+ (company )?alumni( .*)?|.*\bapplicants?\b.*|[\s­͏‌]*)$/i;
const ALERT_SALARY = /(?:\$|£|€|\b(?:aed|sar|qar|omr|pkr|rs\.?|usd|gbp|eur)\s?)[\d,.]+|\b\d[\d,.]*\s*(?:k\b|a (?:month|year|hour|day))|\bper (?:month|year|annum|hour)\b/i;
const alertCards = (html, linkRx) => {
  const rx = linkRx instanceof RegExp ? linkRx : new RegExp(linkRx, 'i');
  let h = String(html || '').replace(/<style[\s\S]*?<\/style>|<head[\s\S]*?<\/head>/gi, ' ');
  h = h.replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi, (x, u) => { const v = srcUnwrap(u); return rx.test(v) ? `\n@@LINK ${v}@@\n` : ' '; });
  h = h.replace(/<(br|\/a|\/p|\/div|\/td|\/tr|\/h\d|\/li|\/table|\/span)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  const lines = srcEnt(h).split('\n').map(s => s.replace(/[\s­͏​-‍﻿]+/g, ' ').trim()).filter(Boolean);
  const cards = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(/^@@LINK (.+)@@$/);
    if (m) { const key = srcJobKey(m[1]); if (cur && cur.key === key) continue; cur = { link: m[1], key, lines: [] }; cards.push(cur); continue; }
    if (cur && cur.lines.length < 12) cur.lines.push(line);
  }
  const seen = new Set();
  return cards.filter(c => !seen.has(c.key) && seen.add(c.key)).map(c => {
    let ago = null, salary = '';
    const text = [];
    for (const l of c.lines) {
      if (ago == null && srcAgoDays(l) != null && /ago|posted|today|yesterday/i.test(l) && l.length < 40) { ago = srcAgoDays(l); continue; }
      if (!salary && ALERT_SALARY.test(l) && l.length < 80) { salary = l; continue; }
      if (ALERT_NOISE.test(l)) continue;
      text.push(l);
    }
    let [title = '', company = '', location = ''] = text;
    const dot = company.split(/\s+[·•|]\s+/);
    if (dot.length > 1) { company = dot[0]; location = dot.slice(1).join(', '); }
    title = clean(title).replace(/^(?:easy\s+)?apply\s+(?=\S)/i, '').replace(/\s+(?:easy\s+)?apply$/i, '');   // 19 Nov 2026: Bayt's button text ("Apply ... Apply")
    return { link: c.link, key: c.key, title: clean(title).slice(0, 160), company: clean(company).slice(0, 120), location: clean(location).slice(0, 120), ago_days: ago, salary };
  }).filter(c => c.title && c.title.length > 2);
};

// LinkedIn's public job search page (logged out): each card's job ID, title, company, place and date
const parseLiSearch = html => {
  const out = [];
  for (const blk of String(html || '').split(/<li\b/i).slice(1)) {
    const id = (blk.match(/urn:li:jobPosting:(\d{6,})/) || blk.match(/jobs\/view\/(?:[^"?]*?-)?(\d{6,})/) || [])[1];
    if (!id || out.some(x => x.id === id)) continue;
    const txt = re => clean(stripHtml(srcEnt((blk.match(re) || [])[1] || '')));
    out.push({ id, title: txt(/class="[^"]*base-search-card__title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i),
      company: txt(/class="[^"]*base-search-card__subtitle[^"]*"[^>]*>([\s\S]*?)<\/h4>/i),
      location: txt(/class="[^"]*job-search-card__location[^"]*"[^>]*>([\s\S]*?)<\/span>/i),
      date: (blk.match(/<time[^>]*datetime="([^"]+)"/i) || [])[1] || '' });
  }
  return out.filter(x => x.title);
};
const liSearchUrl = (titles, location, hours, fE) => `${CFG.endpoints.linkedin_search}?keywords=${encodeURIComponent(titles.map(t => /\s/.test(t) ? `"${t}"` : t).join(' OR '))}`
  + `&location=${encodeURIComponent(location)}&f_TPR=r${Math.round((hours || 24) * 3600)}${(fE || []).length ? '&f_E=' + encodeURIComponent(fE.join(',')) : ''}`;

// worth reading? A title on your tracks, not excluded, not SDR/BDR, not senior, in your markets (Other and unknown places too: the
// rules later decide). Returns '' or the reason it is dropped.
const srcTracks = (title) => Object.keys(CFG.tracks).filter(t => CFG.tracks[t].some(w => hasKw(title, w)));
const srcDrop = c => {
  if (!c.title) return 'no title';
  if ('link' in c && !String(c.link || '').trim() && !String(c.company_link || '').trim()) return 'no link';   // 21 Nov 2026: an opaque Google redirect
  if (/^https?:\/\//i.test(String(c.title).trim())) return 'link as title';
  if (!srcTracks(c.title).length) return 'off-track';
  if (excludedTitle(c.title)) return 'excluded title';
  if (sdrTitle(c.title)) return 'SDR/BDR';
  // head, director, VP, chief and principal titles are never 0-3 years; "senior" and "lead" go on to the years rule
  if (seniorHold(c.title, Object.keys(CFG.tracks)) || /\b(head|director|vp|vice president|chief|principal|leaders?)\b/i.test(c.title)) return 'senior title';
  if (c.market === 'Other') return 'outside your markets';
  return '';
};
// score-v22: the order roles are read and chosen in before they are scored (Pipeline's own order where it is known before
// scoring): SALES last, the estimated tier (B for a senior title or a role with no description yet), a tech or start-up
// company, track priority, then the newest
const srcTrack = m => titleTrack(m.title, Object.keys(CFG.tracks), m.sector || '') || srcTracks(m.title)[0] || '';
// score-v22: a role with its full text (not only the alert email's card); and how many roles Apify's details actor may read this
// run (its budget from Plan Sources, at most details.max_per_run). Intake and Role Details use the same count.
const srcHasText = d => !d.alert_only && String(d.description || '').length >= 300;
// score-v23: the checks a role's full text allows before it is chosen for scoring (years asked, a language required, US
// residence for a Remote role): { key, stage, reason } or null. A role with no text yet passes (checked once it has text).
const srcNationals = txt => { for (const p of ((CFG.eligibility_rules || {}).nationals_only || [])) { const m = String(txt || '').match(new RegExp(p, 'i')); if (m) return clean(m[0]).slice(0, 80); } return ''; };
const srcTextCheck = (d, market) => {
  // C3: a nationals-only title is held before choosing, text or not ("Assistant Manager (UAE National)")
  const vieT = vieQuote(d.title);
  if (vieT) return { key: 'vie', stage: 'eligibility', reason: `${CFG.vie_reason || 'V.I.E.: usually EU citizens only'} ("${vieT}")` };
  const natT = srcNationals(d.title);
  if (natT) return { key: 'nationals only', stage: 'eligibility', reason: `Keyword blocker: nationals_only: "${natT}"` };
  if (!srcHasText(d)) return null;
  const txt = d.title + '. ' + d.description;
  const vie = vieQuote(txt);
  if (vie) return { key: 'vie', stage: 'eligibility', reason: `${CFG.vie_reason || 'V.I.E.: usually EU citizens only'} ("${vie}")` };
  const nat = srcNationals(txt);
  if (nat) return { key: 'nationals only', stage: 'eligibility', reason: `Keyword blocker: nationals_only: "${nat}"` };
  const y = yearsIn(txt);
  if (y.n > CFG.max_years_required) return { key: 'years', stage: 'eligibility', reason: `Keyword blocker: years_required: ${y.n}+ (max ${CFG.max_years_required}) ("${y.quote}")` };
  const yr = yearsRangeSenior(d.title, txt);
  if (yr) return { key: 'years', stage: 'eligibility', reason: 'Keyword blocker: ' + yearsRangeReason(yr) };   // 21 Nov 2026
  const L = languageCheck(txt);
  if (L.required.length) return { key: 'language', stage: 'eligibility', reason: 'Keyword blocker: ' + L.required.map(r => `language: ${r.language} required ("${r.quote}")`).join('; ') };
  if (market === 'Remote' || d.auth_check) { const q = workAuthNeeded(txt, 'US', { noSponsor: !d.auth_check }); if (q) return { key: 'US residence', stage: 'eligibility', reason: `Needs US residence (US work authorisation): "${q}"` }; }
  // 20 Nov 2026: residence or a work permit in a market you need a visa for; an on-site place outside your markets in the text
  const rs = residenceNeeded(txt, market);
  if (rs) return { key: 'residence', stage: 'eligibility', reason: `Needs ${rs.country} residence or work permit: "${rs.quote}"` };
  const tj = taskJobQuote(txt);   // 28 Nov 2026
  if (tj) return { key: 'task job', stage: 'check yourself', reason: `${(CFG.task_job || {}).reason || 'Check yourself: paid job-assistance or task job'} ("${tj}")` };
  const os = onsiteElsewhere(d.description);
  if (os) return { key: 'on-site elsewhere', stage: 'eligibility', reason: `On-site in ${os.place} (the posting's text): outside your markets ("${os.quote}")` };
  // score-v24: a UK role that asks for a security clearance (other markets get a Notes line in Filter Postings)
  if (market === 'UK') { const q = clearanceNeeded(txt); if (q) return { key: 'security clearance', stage: 'eligibility', reason: `Needs UK security clearance: "${q}"` }; }
  return null;
};
// score-v23: the company's own board or careers site (daily board check) lists the same role: its entry ({ title, posted, id,
// url, location }), matched on the same title, then a title that contains the other in the role's market; null when none
const srcBoardHit = (d, market, list) => {
  const nt = t => lc(t).replace(/\(.*?\)|[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim(), t = nt(d.title);
  if (!list || t.length < 6) return null;
  return list.find(p => nt(p.title) === t) || list.find(p => (nt(p.title).includes(t) || t.includes(nt(p.title))) && marketInfo(p.location, false).market === market) || null;
};
const srcDetailsSlots = P => { const AP = SRC.apify || {}, AD = AP.details || {};
  const allow = Math.min(((P.apify_allow || {}).linkedin_details) || 0, P.apify_headroom != null ? P.apify_headroom : 0);
  return { allow, n: AP.enabled ? Math.max(0, Math.min(AD.max_per_run || 0, Math.floor(allow / (AD.est_usd_per_job || 1)))) : 0 }; };
const srcTierEst = m => (/\b(senior|sr\.?|lead)\b/i.test(expandAbbr(m.title)) && !(yearsIn(m.description || '').n > 0)) || String(m.description || '').length < 300 ? 'B' : 'A';
const srcPriority = (a, b) => { const ta = a.track || srcTrack(a), tb = b.track || srcTrack(b), ea = a.tier || srcTierEst(a), eb = b.tier || srcTierEst(b);
  return lastTrack(ta) - lastTrack(tb) || (a.reposted ? 1 : 0) - (b.reposted ? 1 : 0) || (ea === eb ? 0 : ea === 'A' ? -1 : 1) || techCo(b) - techCo(a) || trackRank(ta) - trackRank(tb) || (b.date_ms || 0) - (a.date_ms || 0); };
// score-v23: LinkedIn's "Reposted" flag, from an Apify item (any repost field, or the posted-ago text)
const srcReposted = x => !!x && (Object.keys(x).some(k => /repost/i.test(k) && x[k] === true) || /\breposted\b/i.test(String(x.postedAgo || x.postedTimeAgo || x.postedAtRelative || x.postedAt || '')));
const srcMarket = (loc, remote) => { const mi = loc ? marketInfo(loc, !!remote) : { market: '', note: '' }; return { market: mi.market || '', market_note: mi.note || '', auth_check: mi.auth_check || '' }; };

// the month of a counter: Apify's usage cycle, or JSearch's reset day
const srcCycleStart = day => { const d = new Date(CFG.started_ms); let y = d.getUTCFullYear(), m = d.getUTCMonth(); if (d.getUTCDate() < day) { m--; if (m < 0) { m = 11; y--; } } return new Date(Date.UTC(y, m, day)).toISOString().slice(0, 10); };
const srcRand = (a, b) => a + Math.random() * (b - a);
const srcSleep = ms => new Promise(r => setTimeout(r, ms));
// ---- end sources ----
