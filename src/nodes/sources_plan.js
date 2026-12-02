// SOURCES, step 1 (Batch C, score-v21): what the job sources may do this run. Reads sources_state.json (counters, the emails
// already used, LinkedIn's day) and Apify's usage for the month (Apify Usage, Apify Run List: free calls), then plans:
// the alert-email searches (one per sender, every folder), the Apify runs within each budget and the $4.50 stop, JSearch
// within its daily and monthly caps, and the LinkedIn page loads left today. Outputs one item per email search.
//@helpers
//@sources
const FOCUS = runFocus();   // 2 Dec 2026 (Part B): Apify, Indeed, JSearch and the LinkedIn search for the focus market only
let state = {};
try { const b = ($input.first() || {}).binary; if (b && b.data) state = JSON.parse((await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8')) || {}; } catch (e) { state = {}; }
const today = CFG.today;
const notes = [];
const plan = { enabled: !!SRC.enabled, today, mail: [], apify: [], jsearch: [], li: { search_left: 0, job_left: 0, stopped: '' }, apify_month: null, apify_spent: {}, jsearch_month: 0, state };
if (!SRC.enabled) return [{ json: { url: '', plan } }];

// ---- alert emails: every folder (the Job Alerts folder is where the rules put them; the search is the safety net) ----
const A = SRC.alerts || {};
if (A.enabled) {
  const since = new Date(CFG.started_ms - (A.days || 3) * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
  for (const s of A.senders || []) {
    // score-v23: a sender domain is searched with Outlook's search (KQL; no $orderby with $search); Sources Postings checks the domain
    if (!s.from && s.from_domain) {
      const kql = `from:${s.from_domain} AND received>=${since.slice(0, 10)}`;
      plan.mail.push({ sender: s.name, url: `${CFG.endpoints.graph}/me/messages?$search=${encodeURIComponent('"' + kql + '"')}`
        + `&$top=${Math.min(A.max_emails || 60, 100)}&$select=id,subject,from,receivedDateTime,body,parentFolderId` });
      continue;
    }
    if (!s.from) continue;
    const filter = `receivedDateTime ge ${since} and from/emailAddress/address eq '${s.from.replace(/'/g, "''")}'`;
    plan.mail.push({ sender: s.name, url: `${CFG.endpoints.graph}/me/messages?$filter=${encodeURIComponent(filter)}&$orderby=${encodeURIComponent('receivedDateTime desc')}`
      + `&$top=${Math.min(A.max_emails || 60, 100)}&$select=id,subject,from,receivedDateTime,body,parentFolderId` });
  }
}

// ---- Apify: the month's usage, each job's spend this cycle, and what today may use ----
const AP = SRC.apify || {};
const U = (() => { try { return ($('Apify Usage').first().json || {}).data || null; } catch (e) { return null; } })();
const runs = (() => { try { return ((($('Apify Run List').first().json || {}).data || {}).items) || []; } catch (e) { return []; } })();
if (AP.enabled && U && U.usageCycle) {
  const start = Date.parse(U.usageCycle.startAt), end = Date.parse(U.usageCycle.endAt);
  const total = Number(U.totalUsageCreditsUsdAfterVolumeDiscount ?? U.totalUsageCreditsUsd ?? NaN);
  const days = Math.max(1, Math.round((end - start) / 864e5)), dayIdx = Math.max(0, Math.floor((CFG.started_ms - start) / 864e5));
  const jobOf = id => id === AP.linkedin.actor_id || id === AP.linkedin.fallback_id ? 'linkedin_search' : id === AP.details.actor_id ? 'linkedin_details'
    : id === AP.indeed.actor_id || id === AP.indeed.fallback_id ? 'indeed' : '';
  const spent = { linkedin_search: 0, linkedin_details: 0, indeed: 0 };
  for (const r of runs) { const j = jobOf(r.actId); if (j && Date.parse(r.startedAt) >= start) spent[j] += Number(r.usageTotalUsd || 0); }
  // score-v31: the company search runs on the same actor as LinkedIn search; its own spend (kept in sources_state) is taken back out
  const cs0 = (state.apify || {}).company_usd || {};
  spent.company_search = cs0.cycle === new Date(start).toISOString().slice(0, 10) ? Number(cs0.usd || 0) : 0;
  spent.linkedin_search = Math.max(0, spent.linkedin_search - spent.company_search);
  plan.apify_month = Number.isFinite(total) ? Math.round(total * 1000) / 1000 : null;
  plan.apify_spent = Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
  plan.apify_cycle = new Date(start).toISOString().slice(0, 10);
  let headroom = Number.isFinite(total) ? AP.stop_usd - total : 0;
  const allow = job => Math.min(headroom, (AP.budgets[job] || 0) * Math.min(1, (dayIdx + 1) / days) - spent[job]);
  plan.apify_allow = { linkedin_search: allow('linkedin_search'), linkedin_details: allow('linkedin_details'), company_search: allow('company_search'), indeed: allow('indeed') };
  if (!Number.isFinite(total)) notes.push('Apify: usage not readable, no Apify run');
  else if (headroom <= 0) notes.push(`Apify: month's usage $${total.toFixed(2)} reached the $${AP.stop_usd} stop`);
  const st = state.apify || {};
  // LinkedIn search: your 20 alerts, one start URL each; alfalfa unless it failed twice in a row
  const L = AP.linkedin, urls = [];
  for (const s of AP.searches || []) for (const m of s.markets) if (!FOCUS || m === FOCUS) urls.push({ url: liSearchUrl(s.titles, AP.locations[m] || m, L.hours, s.f_E), name: `${s.name} ${m}` });
  const useFb = (st.li_fail || 0) >= 2;
  const perJob = useFb ? L.fallback_usd_per_job : L.est_usd_per_job;
  const cap = Math.floor(Math.max(0, allow('linkedin_search')) / perJob);
  const maxJobs = Math.min(useFb ? L.fallback_max : L.max_jobs, cap);
  if (urls.length && maxJobs >= urls.length) {
    const titleInclude = [...new Set(Object.values(CFG.tracks).flat())];
    const half = Math.ceil(urls.length / 2);
    for (const part of [urls.slice(0, half), urls.slice(half)]) {
      const per = Math.max(1, Math.floor(maxJobs / urls.length));
      const input = useFb ? { urls: part.map(u => u.url), limitPerSource: per, scrapeCompany: false, datePosted: 'past24Hours' }
        : { startUrls: part.map(u => ({ url: u.url })), maxJobs: per, postedWithinHours: L.hours, scrapeDetails: true, sortBy: 'date', titleInclude };
      plan.apify.push({ kind: useFb ? 'li_fallback' : 'li', actor: useFb ? L.fallback : L.actor, input, label: part.map(u => u.name).join(', '), est_usd: per * part.length * perJob });
    }
    headroom -= maxJobs * perJob;
    if (useFb) notes.push(`Apify LinkedIn: ${L.actor} failed ${st.li_fail} runs in a row, using ${L.fallback}`);
  } else if (Number.isFinite(total)) notes.push(`Apify LinkedIn: no run today (budget left $${Math.max(0, allow('linkedin_search')).toFixed(3)})`);
  // score-v31 (8b): LinkedIn company search for the "Google only" targets, one run, names grouped per market
  // score-v32: also any other target whose last careers check failed (blocked, 403/429, bot check, sign-in, no job list, reader
  // error: the Careers Board text, or today's board check); dream targets and companies with a Tier A Pipeline row first
  const CSr = AP.company_search || {};
  if (CSr.enabled && (AP.budgets || {}).company_search) {
    const never = (CFG.targets.never || []).map(lc), byMarket = new Map(), names = [];
    const BC = (() => { try { return $('Board Check').first().json || {}; } catch (e) { return {}; } })();
    const failedBoards = new Set([...(BC.boards_failed || []), ...(BC.careers_failed || [])].map(x => lc(String(x).split('/').slice(1).join('/'))));
    const blockedCos = new Set((BC.careers_blocked || []).flatMap(b => [].concat(b.companies || [])).map(c => normName(c)));
    const tierA = new Set(readRows('Read Pipeline').filter(r => clean(cellOf(r, 'Tier')) === 'A').map(r => normName(cellOf(r, 'Company'))));
    const cand = [];
    let extra = 0;
    for (const r of readRows('Read Target Companies')) {
      const co = clean(cellOf(r, 'Company')), m = clean(cellOf(r, 'Market'));
      if (!co || never.includes(lc(cellOf(r, 'Status'))) || !(AP.locations || {})[m] || (FOCUS && m !== FOCUS)) continue;
      const gOnly = /^google only/i.test(clean(cellOf(r, 'Careers Platform')));
      if (!gOnly && !careersCheckFailed(r, failedBoards, blockedCos)) continue;
      cand.push({ co, m, extra: !gOnly, first: dreamTarget(co) || tierA.has(normName(co)) ? 0 : 1 });
    }
    cand.sort((a, b) => a.first - b.first);
    for (const c of cand.slice(0, CSr.max_names || 60)) {
      const nm = c.co.replace(/\s+(Middle East|UK|MENA|KSA|UAE)$/i, '').trim();
      if (!byMarket.has(c.m)) byMarket.set(c.m, []);
      if (!byMarket.get(c.m).includes(nm)) byMarket.get(c.m).push(nm);
      if (!names.includes(nm)) { names.push(nm); if (c.extra) extra++; }
    }
    plan.company_search = { targets: names.length, extra, left_out: Math.max(0, cand.length - (CSr.max_names || 60)) };
    const urlsC = [], per_url = CSr.names_per_url || 10;
    for (const [m, list] of byMarket) for (let i = 0; i < list.length; i += per_url) {
      const part = list.slice(i, i + per_url);
      urlsC.push({ url: `${CFG.endpoints.linkedin_search}?keywords=${encodeURIComponent(part.map(n => `"${n}"`).join(' OR '))}&location=${encodeURIComponent(AP.locations[m])}&f_TPR=r${Math.round((CSr.hours || 24) * 3600)}`, name: `${m}: ${part.length} companies` });
    }
    const leftC = Math.max(0, Math.min(allow('company_search'), headroom));
    const maxC = Math.min(CSr.max_jobs || 60, Math.floor(leftC / L.est_usd_per_job));
    if (urlsC.length && maxC >= urlsC.length && (st.li_fail || 0) < 2) {
      const per = Math.max(1, Math.floor(maxC / urlsC.length));
      plan.apify.push({ kind: 'li_company', actor: L.actor, label: `LinkedIn company search (${names.length} targets, ${extra} with a failed careers check)`, companies: names, extra, est_usd: per * urlsC.length * L.est_usd_per_job,
        input: { startUrls: urlsC.map(u => ({ url: u.url })), maxJobs: per, postedWithinHours: CSr.hours || 24, scrapeDetails: true, sortBy: 'date', titleInclude: [...new Set(Object.values(CFG.tracks).flat())] } });
      headroom -= per * urlsC.length * L.est_usd_per_job;
    } else if (urlsC.length) notes.push(`Apify company search: no run today (budget left $${leftC.toFixed(3)}${(st.li_fail || 0) >= 2 ? ', LinkedIn actor failing' : ''})`);
  }
  // Indeed: a few countries a run, in turn, 3 days back, only postings not returned before
  const I = AP.indeed, cs = Object.entries(I.countries || {});
  const rot = Number(st.indeed_rot || 0) % Math.max(1, cs.length);
  // 2 Dec 2026 (Part B): a focused run asks Indeed for that market only (the turn order is kept for the next All markets run)
  const pick = FOCUS ? cs.filter(([m]) => m === FOCUS).slice(0, 1) : cs.slice(rot).concat(cs.slice(0, rot)).slice(0, I.countries_per_run || 3);
  plan.indeed_rot_next = FOCUS ? rot : (rot + pick.length) % Math.max(1, cs.length);
  let indeedLeft = allow('indeed');
  for (const [market, code] of pick) {
    if (indeedLeft < I.est_usd_per_run) { notes.push(`Apify Indeed: budget left $${Math.max(0, indeedLeft).toFixed(3)}, ${market} skipped`); continue; }
    plan.apify.push({ kind: 'indeed', market, actor: I.actor, label: `Indeed ${market}`, est_usd: I.est_usd_per_run,
      input: { query: JSON.stringify(I.queries), country: code, postedDays: I.days, maxResults: I.max_results, sort: 'date', incrementalMode: true, stateKey: `job-agent-${lc(code)}`,
        descriptionFormat: 'text', descriptionMaxLength: 6000, compact: false } });
    indeedLeft -= I.est_usd_per_run; headroom -= I.est_usd_per_run;
  }
  // the Indeed fallback: the UK or the UAE when blackfalcondata found nothing there two runs in a row; 10 a day at most
  const fbDay = (st.indeed_fb_day || {}).date === today ? st.indeed_fb_day.n : 0;
  let fbLeft = Math.max(0, (I.fallback_max_day || 0) - fbDay);
  for (const [market, code] of Object.entries(I.fallback_countries || {})) {
    if (FOCUS && market !== FOCUS) continue;
    if (((st.indeed_zero || {})[market] || 0) < 2 || fbLeft <= 0) continue;
    const n = Math.min(5, fbLeft), est = n * I.fallback_usd_per_job;
    if (indeedLeft < est || headroom < est) continue;
    const q = I.queries[(Number(st.indeed_fb_q || 0)) % I.queries.length];
    plan.apify.push({ kind: 'indeed_fallback', market, actor: I.fallback, label: `Indeed fallback ${market}`, est_usd: est, n,
      input: { position: q, country: code, location: '', maxItems: n, parseCompanyDetails: false, saveOnlyUniqueItems: true, followApplyRedirects: false } });
    fbLeft -= n; indeedLeft -= est; headroom -= est;
    notes.push(`Indeed fallback for ${market}: blackfalcondata found nothing there ${(st.indeed_zero || {})[market]} runs in a row`);
  }
  plan.apify_headroom = headroom;
} else if (AP.enabled) notes.push('Apify: usage not readable, no Apify run');

// ---- JSearch: two a day at most, never past month_cap this month ----
const J = SRC.jsearch || {};
const js = state.jsearch || {};
const cycle = srcCycleStart(J.reset_day || 15);
const used = js.cycle === cycle ? Number(js.count || 0) : 0;
const usedToday = (js.day || {}).date === today ? js.day.n : 0;
plan.jsearch_month = used; plan.jsearch_cycle = cycle;
if (J.enabled) {
  let left = Math.min((J.per_day || 0) - usedToday, (J.month_cap || 0) - used);
  const rot = Number(js.rot || 0);
  for (const s of J.searches || []) {
    if (left <= 0) break;
    // Part B (2 Dec 2026): a focused run asks only for that market's country (the Gulf search for UAE, Saudi Arabia or Qatar)
    const fgl = FOCUS ? ((CFG.markets[FOCUS] || {}).gl || '') : '';
    if (FOCUS && s.market !== FOCUS && !(fgl && [].concat(s.country).includes(fgl))) continue;
    const title = s.titles[rot % s.titles.length];
    const country = FOCUS && fgl && [].concat(s.country).includes(fgl) ? fgl : [].concat(s.country)[rot % [].concat(s.country).length];
    plan.jsearch.push({ market: s.market, title, country, url: `${CFG.endpoints.jsearch}/search-v2?query=${encodeURIComponent(title)}&country=${country}&language=en&date_posted=today&num_pages=1&page=1` });
    left--;
  }
  if (used >= (J.month_cap || 0)) notes.push(`JSearch: ${used} requests this month, cap ${J.month_cap} reached`);
}

// ---- LinkedIn logged out: page loads left today ----
const LI = SRC.linkedin || {};
const lt = (state.li || {}).date === today ? state.li : { date: today, search: 0, job: 0, stopped: '' };
plan.li_last_ms = Number(state.li_last_ms || 0);
plan.li = { last_ms: Number(state.li_last_ms || 0), search_left: lt.stopped || !LI.search ? 0 : Math.max(0, (LI.search_pages || 0) - lt.search), job_left: lt.stopped ? 0 : Math.max(0, (LI.job_pages || 0) - lt.job), stopped: lt.stopped || '', used: lt };
if (lt.stopped) notes.push(`LinkedIn: stopped today (${lt.stopped})`);
// 28 Nov 2026: LinkedIn blocked its first request on each of the last block_days days -> no search today (job pages and the open check stay)
{ const nb = Number(LI.block_days || 0), fb = state.li_first_blocks || [];
  const days = Array.from({ length: nb }, (_, i) => new Date(Date.parse(today + 'T00:00:00Z') - (i + 1) * 864e5).toISOString().slice(0, 10));
  if (nb > 0 && days.every(d => fb.includes(d))) { plan.li.backoff = `LinkedIn blocked its first request on ${days.slice().reverse().join(' and ')}`; notes.push('LinkedIn search: ' + plan.li.backoff + ', no search today'); }
  // 29 Nov 2026: a day after LinkedIn blocked its first request, the open check reads no LinkedIn job pages (company pages only)
  const yday = new Date(Date.parse(today + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  if ((CFG.open_check || {}).skip_li_after_block !== false && fb.includes(yday)) { plan.li.oc_backoff = `LinkedIn blocked its first request on ${yday}`; notes.push('Open check: ' + plan.li.oc_backoff + ', no LinkedIn job pages today'); } }
// 27 Nov 2026 pm: a light run reads no alert mail and starts no Apify or JSearch run, and makes no LinkedIn search; the open
// check keeps its LinkedIn job pages
const LIGHT = lightRun() || (backlogRun() ? 'evening backlog run' : '');   // 2 Dec 2026 (Part G): the backlog run reads no source either
if (LIGHT) { plan.mail = []; plan.apify = []; plan.jsearch = []; plan.li.search_left = 0; plan.light = LIGHT; notes.push('Light run: no alert mail, Apify, JSearch or LinkedIn search'); }
plan.notes = notes;
return plan.mail.length ? plan.mail.map((m, i) => ({ json: { ...m, ...(i === 0 ? { plan } : {}) } })) : [{ json: { url: '', plan } }];
