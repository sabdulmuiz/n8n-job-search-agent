// INTAKE (code): which Target Companies this run researches, plus the companies discovery found.
//  - Status: To research (or blank) first; Researched / Contacted / Applied again once Last Researched is older
//    than recheck_after_days; Parked never. A new Job Link is always processed (only that link, if the company
//    was researched recently).
//  - Skipped: companies on Suppression, and companies with a Rejected / Withdrawn Pipeline row in the last skip_company_days.
//  - A Job Link already in Pipeline (Job Link or Apply Link), or held in the last recheck_after_days, is not processed again.
//  - Order: new Job Links and discovered roles first, then To research, then market priority, then the longest since last research.
//  Discovered companies that are not in Target Companies and not researched this run are added there as To research.
//  - One active role per company (score-v8): each company carries its active Pipeline rows and how many it may have.
//    A company below its limit with roles held as "Another role at ... is active" is researched again so the best
//    of them can come back (score-v11: they pass the same freshness check as any other role).
//  - score-v11: on a row the agent added from discovery ("Added by the agent from discovery" in Notes), the Job Link is the
//    agent's, not yours: it is read as a discovered role (freshness and every filter apply) and only when the company is due.
//    Write "my link" in that row's Notes to make its Job Links yours.
//  - score-v12: the daily board check (Board Check) names companies whose board has a new matching role. They are
//    researched in full this run (even if researched recently), after your Job Links and ahead of the rest of the queue.
//  - sponsor-v1: each company carries its UK sponsor result (Sponsor Finish). Discovery adds a new UK company only when it is a
//    licensed Skilled Worker sponsor; a UK Target Companies row that is not one is not researched (unless it has a Job Link).
//@helpers
//@sources
const urls = s => String(s || '').split(/[\s,;|]+/).map(x => x.trim()).filter(x => /^https?:\/\//i.test(x) || /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(x)).map(x => /^https?:/i.test(x) ? x : 'https://' + x);
const T = CFG.targets;
const statusIn = (s, list) => list.some(x => lc(x) === lc(s));
const recentCut = CFG.recheck_after_days;
// score-v31 (8c): a Google only target whose own site blocks the agent has only Google to go on, so it is searched weekly
const blockedTarget = r => /^google only/i.test(clean(cellOf(r, 'Careers Platform'))) && /blocked|blocks the agent|bot check|refused|sign[ -]?in|http 40[13]|http 429/i.test(cellOf(r, 'Careers Board'));
const cutFor = r => blockedTarget(r) ? Math.min(recentCut, CFG.blocked_recheck_days || recentCut) : recentCut;

const targets = readRows('Read Target Companies');
const handledLinks = new Set();
const pipeByCompany = new Map();   // Pipeline links and roles per company: those postings are not added again
const lastAgent = new Map();       // latest agent research per company (Pipeline rows with a Run ID, Holds)
const skipCompany = new Map();     // Rejected / Withdrawn recently
const activeByCompany = new Map(); // Pipeline rows that are not closed (closed_statuses): one active role per company
const touch = (map, k, t) => { if (Number.isFinite(t) && !(map.get(k) >= t)) map.set(k, t); };
for (const r of readRows('Read Pipeline')) {
  const n = normName(cellOf(r, 'Company'));
  if (!pipeByCompany.has(n)) pipeByCompany.set(n, { links: [], roles: [] });
  const pc = pipeByCompany.get(n);
  // score-v23: the row's LinkedIn URL is the same job too (a source role found on LinkedIn is not added again)
  for (const l of [cellOf(r, 'Job Link'), cellOf(r, 'Apply Link'), cellOf(r, 'LinkedIn URL')].filter(Boolean)) { handledLinks.add(canonUrl(l)); pc.links.push(canonUrl(l)); }
  if (cellOf(r, 'Role')) pc.roles.push(normRole(cellOf(r, 'Role')));
  if (/^a$/i.test(String(cellOf(r, 'Tier')).trim())) pc.tier_a = true;   // score-v23: a company with a Tier A row keeps its recheck
  if (isActiveStatus(cellOf(r, 'Status'))) {
    if (!activeByCompany.has(n)) activeByCompany.set(n, []);
    activeByCompany.get(n).push({ id: cellOf(r, 'ID'), role: cellOf(r, 'Role'), link: canonUrl(cellOf(r, 'Job Link')) });
  }
  if (cellOf(r, 'Run ID')) touch(lastAgent, n, toMs(cellOf(r, 'Date Added')));
  if (statusIn(cellOf(r, 'Status'), CFG.skip_company_statuses || [])) {
    const t = Math.max(...['Date Added', 'Applied Date', 'Outreach Date', 'Interview Date'].map(k => toMs(cellOf(r, k))).filter(Number.isFinite), -Infinity);
    if (!Number.isFinite(t) || daysAgo(t) <= (CFG.skip_company_days || 0)) skipCompany.set(n, cellOf(r, 'Status'));
  }
}
const heldByCompany = new Map();   // every job link with a hold, any date (Pinpoint postings are never processed twice)
const autofillTried = new Set();   // companies the agent already searched for a Domain / Careers Page
const heldForActive = new Map();   // links held because another role at the company was active
const retryByCompany = new Map();  // score-v10: roles whose scoring failed, with the day they were first found
const heldForCap = new Map();      // score-v16: SALES roles held by the run's SALES cap in the last freshness_days: they come back
const sponsorHeld = [];           // Batch D: sponsor holds within freshness_days ({ hn, links })
const notScoredBefore = new Set(); // score-v22: role-first roles already listed as "Not scored today" (listed once)
for (const r of readRows('Read Holds')) {
  const stage = lc(cellOf(r, 'Stage'));
  if (stage === 'scoring' && cellOf(r, 'Job Link') && /parse failed|model limit/i.test(cellOf(r, 'Reason'))) {
    const hn = normName(cellOf(r, 'Company')), k = canonUrl(cellOf(r, 'Job Link')), t = toMs(cellOf(r, 'Date'));
    if (!retryByCompany.has(hn)) retryByCompany.set(hn, {});
    const m = retryByCompany.get(hn); if (Number.isFinite(t) && !(m[k] <= t)) m[k] = t;
    if (/model limit/i.test(cellOf(r, 'Reason'))) continue;   // score-v25: not scored for Groq's daily limit: not handled, it comes back
  }
  if (stage === 'auto-fill') autofillTried.add(normName(cellOf(r, 'Company')));
  if (stage === 'intake' || stage === 'setup') continue;          // batch notes do not count as research
  if (cellOf(r, 'Job Link') && /^Another role at .* is active/i.test(cellOf(r, 'Reason'))) {
    const hn = normName(cellOf(r, 'Company'));
    if (!heldForActive.has(hn)) heldForActive.set(hn, []);
    heldForActive.get(hn).push(canonUrl(cellOf(r, 'Job Link')));
  }
  // score-v22: a role-first role not scored that day waits in sources_state.json and is looked at again
  if (stage === 'not scored' && cellOf(r, 'Job Link')) { notScoredBefore.add(canonUrl(cellOf(r, 'Job Link'))); continue; }
  if (stage === 'sales cap' && cellOf(r, 'Job Link')) {
    const t = toMs(cellOf(r, 'Date'));
    if (Number.isFinite(t) && daysAgo(t) <= CFG.freshness_days) { const hn = normName(cellOf(r, 'Company')); (heldForCap.get(hn) || heldForCap.set(hn, []).get(hn)).push(canonUrl(cellOf(r, 'Job Link'))); }
    continue;   // not "already held": the role is looked at again (its posting date still decides freshness)
  }
  const links = holdLinks(r);   // score-v23: a grouped row ("N roles") lists every link in its Reason
  // Batch D (27 Nov 2026 pm2): a role held for the UK sponsor check in the last freshness_days comes back once its company is Yes
  if (stage === 'sponsor' && links.length) { const t0 = toMs(cellOf(r, 'Date')); if (Number.isFinite(t0) && daysAgo(t0) <= CFG.freshness_days) sponsorHeld.push({ hn: normName(cellOf(r, 'Company')), links: links.map(canonUrl) }); }
  if (links.length && !/not scored this run/i.test(cellOf(r, 'Reason'))) {
    const hn = normName(cellOf(r, 'Company'));
    if (!heldByCompany.has(hn)) heldByCompany.set(hn, []);
    heldByCompany.get(hn).push(...links.map(canonUrl));
  }
  const t = toMs(cellOf(r, 'Date'));
  if (!Number.isFinite(t) || daysAgo(t) > recentCut) continue;
  for (const l of links) handledLinks.add(canonUrl(l));
  if (cellOf(r, 'Company')) touch(lastAgent, normName(cellOf(r, 'Company')), t);
}
const suppressed = new Set();
for (const r of readRows('Read Suppression')) {
  const type = lc(cellOf(r, 'Type')), v = lc(cellOf(r, 'Value'));
  if (!v) continue;
  if (type === 'company') suppressed.add('name:' + normName(v));
  if (type === 'domain') suppressed.add('domain:' + v.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]);
}

const byKey = new Map();
const pending = [];
// 2 Dec 2026 (Part B): Market focus. Only that market's Target Companies rows, discovered roles and source roles are taken;
// the others are not touched (their due dates stay; source roles wait in sources_state.json, not marked handled or lost)
const FOCUS = runFocus();
const BACKLOG = backlogRun();
let focusSkipped = 0;
const stats = { targets_total: targets.length, targets_due: 0, duplicates: 0, skipped_recent: 0, skipped_parked: 0, suppressed_companies: 0,
  missing_company: 0, deferred_by_cap: 0, job_links_in: 0, job_links_already_handled: 0 };
targets.forEach((r, idx) => {
  const company = cellOf(r, 'Company');
  if (!company) { stats.missing_company++; return; }
  const careers = cellOf(r, 'Careers Page');
  const jobLinks = urls(cellOf(r, 'Job Link', 'Job Links'));
  const hiring = urls(cellOf(r, "Contact's LinkedIn")).filter(u => handleOf(u));
  let domain = lc(cellOf(r, 'Website Domain')).replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  for (const u of [careers, ...jobLinks]) {
    if (domain || !u || ATS_OR_SOCIAL.test(hostOf(u))) continue;
    domain = hostOf(u).replace(/^(careers|jobs|apply|join|work)\./, '');
  }
  const nameKey = 'name:' + normName(company);
  const key = domain ? 'domain:' + domain : nameKey;
  const existing = byKey.get(key) || byKey.get(nameKey);
  if (existing) {                                           // duplicate row: keep the first, add its links
    stats.duplicates++;
    existing._links.push(...jobLinks); existing.hiring_contacts.push(...hiring);
    if (!existing.careers_page && careers) existing.careers_page = careers;
    return;
  }
  const status = cellOf(r, 'Status');
  const tracks = tracksForFit(cellOf(r, 'Track Fit', 'Track'));   // Multiple or empty = all; GTM also brings SALES
  const seen = [toMs(cellOf(r, 'Last Researched')), lastAgent.get(normName(company))].filter(Number.isFinite);
  const last_ms = seen.length ? Math.max(...seen) : NaN;
  const agentRow = /added by the agent from discovery/i.test(cellOf(r, 'Notes')) && !/\bmy link\b/i.test(cellOf(r, 'Notes'));
  const sourceRow = /added by the agent from job sources/i.test(cellOf(r, 'Notes'));   // score-v23: a role-first company
  const c = {
    company, tc_name: r.Company !== undefined ? r.Company : company, tc_status: status, domain, key, agent_row: agentRow, source_row: sourceRow,
    market: normMarket(cellOf(r, 'Market')), order: idx,
    tracks,
    careers_page: careers, _links: [...jobLinks], hiring_contacts: [...hiring], tc_notes: cellOf(r, 'Notes'),
    careers_platform: cellOf(r, 'Careers Platform'), careers_board: cellOf(r, 'Careers Board'),   // score-v20: the careers site's system
    startup: /^(y|yes|true|1)$/i.test(cellOf(r, 'Startup')),
    sector: cellOf(r, 'Sector'), favoured: favouredSector(cellOf(r, 'Sector')) ? 1 : 0,   // favoured_sectors (score-v7)
    linkedin_name: cellOf(r, 'Company LinkedIn Name') || company,
    first: statusIn(status, T.first), never: statusIn(status, T.never),
    due: statusIn(status, T.first) || (!statusIn(status, T.never) && (!Number.isFinite(last_ms) || daysAgo(last_ms) > cutFor(r))), blocked_site: blockedTarget(r),
    last_ms: Number.isFinite(last_ms) ? last_ms : 0, source: 'targets'
  };
  c.market_rank = rankOfMarket(c.market);
  byKey.set(key, c); byKey.set(nameKey, c);
  const bd = boardOf(careers || '');           // score-v10: a discovered link on this company's own board joins this row
  if (bd && !byKey.has('board:' + bd.join(':').toLowerCase())) byKey.set('board:' + bd.join(':').toLowerCase(), c);
  // E (2 Dec 2026): never researched = To research with no Last Researched and no agent research on record
  c.never_researched = c.first && !Number.isFinite(last_ms);
  if (FOCUS && c.market !== FOCUS) { focusSkipped++; c.focus_out = true; }
  pending.push(c);
});

// score-v23: targets that share one careers site (the same Careers Board, read by a careers-site reader): a posting belongs to
// the target for its market (EY [UK] and EY MENA [UAE]); Filter Postings leaves it to that target (its sponsor check included)
const groupBy = new Map();
for (const c of pending) {
  const b = lc(clean(c.careers_board || '')), plat = c.careers_platform || '';
  if (!b || !plat || /^google only/i.test(plat) || /\s/.test(b)) continue;
  (groupBy.get(b) || groupBy.set(b, []).get(b)).push(c);
}
for (const list of groupBy.values()) if (list.length > 1) {
  const members = list.map(c => ({ company: c.company, market: c.market, order: c.order }));
  for (const c of list) c.group = members;
}
// score-v23: a source's or discovery's name for one of your targets ("BDO UK" = BDO, company_aliases) is read as that target
const targetNames = pending.map(c => c.company);
// sponsor-v1: the UK sponsor check (Sponsor Finish): each company's result, by name
let SP = { by_company: {}, holds: [] };
try { SP = $('Sponsor Finish').first().json || SP; } catch (e) {}
const SPC = CFG.sponsor_check || {};
const spOn = !!SPC.enabled && !!SP.register;
const spMarkets = SPC.markets || ['UK'];
const sponsorOf = name => (SP.by_company || {})[normName(name)] || null;
// score-v42: the Netherlands IND register check (NL Sponsor): each Netherlands company's answer, by name. A company not in
// Target Companies or Pipeline (a source or discovered role) is matched here against the register's names.
let NLS = { nl_by_company: {}, nl_names: [], nl_register: null };
try { NLS = { ...NLS, ...($('NL Sponsor').first().json || {}) }; } catch (e) {}
const nlOn = !!(CFG.nl_sponsor || {}).enabled, nlMarket = (CFG.nl_sponsor || {}).market || 'Netherlands';
let nlReg = null;
const nlOf = name => {
  if (!nlOn) return null;
  const n = normName(name); if (!n) return null;
  const by = NLS.nl_by_company || (NLS.nl_by_company = {});
  if (by[n]) return by[n];
  if (!(NLS.nl_names || []).length) return null;
  if (!nlReg) nlReg = nlIndex(NLS.nl_names);
  return (by[n] = { company: clean(name), ...nlFind(name, nlReg, (CFG.nl_sponsor || {}).confirmed || {}) });
};
const discSponsor = [];   // UK companies discovery found that are not licensed sponsors (not added)
// Batch D: a sponsor hold whose company the check now says Yes is no longer "handled": the role is looked at again (every other
// check, its posting date included, still applies)
const sponsorReopened = [];
for (const h of sponsorHeld) {
  const sp = (SP.by_company || {})[h.hn];
  if (!spOn || !sp || sp.status !== 'Yes') continue;
  const inPipe = new Set([...pipeByCompany.values()].flatMap(pc => pc.links));
  for (const k of h.links) if (!inPipe.has(k)) { handledLinks.delete(k); sponsorReopened.push(k); }
  const list = heldByCompany.get(h.hn);
  if (list) heldByCompany.set(h.hn, list.filter(k => !sponsorReopened.includes(k)));
}
stats.sponsor_reopened = sponsorReopened.length;

// ---- roles found by discovery: join their company in Target Companies, or bring a new company in ----
let disc = { discovered: [], stats: {} };
try { disc = $('Discovered Postings').first().json || disc; } catch (e) {}
// Batch C (score-v21): roles from the job sources (alert emails, Apify, JSearch, LinkedIn search). score-v22: they take the
// role-first path below (each role checked and ranked on its own); with role_first off they go the way of discovery's
let srcs = { discovered: [], holds: [], run: {} };
try { srcs = $('Sources Done').first().json || srcs; } catch (e) {}
const RF0 = ((CFG.sources || {}).role_first) || {};
let RF = RF0;
const srcRoles = RF.enabled && !backlogRun() ? (srcs.discovered || []) : [];   // Part G: the backlog run scores no source role (they keep waiting)
disc = { ...disc, discovered: [...(disc.discovered || []), ...(RF.enabled ? [] : (srcs.discovered || []))], holds: [...(disc.holds || []), ...(srcs.holds || [])] };
const trackOf = title => Object.keys(CFG.tracks).filter(t => CFG.tracks[t].some(w => hasKw(title, w)));
const discSkipped = [];   // score-v10: roles discovery found that are not worth a company slot (one Holds row lists them)
const snippetYears = t => { const m = String(t || '').match(/(\d{1,2})\s*(?:\+|to|-|–)\s*(?:\d{1,2}\s*)?years?/i); return m ? Number(m[1]) : 0; };
for (const d of disc.discovered || []) {
  if (FOCUS && d.market && d.market !== FOCUS) { stats.focus_skipped_discovery = (stats.focus_skipped_discovery || 0) + 1; continue; }
  d.company = aliasOf(d.company, targetNames);
  if (isAggregator(d.company)) { stats.discovery_off_track = (stats.discovery_off_track || 0) + 1; discSkipped.push(`${d.company} (${d.title}: job aggregator, ${d.link})`); continue; }
  const k = canonUrl(d.link);
  if (handledLinks.has(k)) { stats.discovery_already_handled = (stats.discovery_already_handled || 0) + 1; continue; }
  const bd = boardOf(d.link);
  let c = byKey.get('name:' + normName(d.company)) || (bd && byKey.get('board:' + bd.join(':').toLowerCase()));
  // discovery is a keyword search: a title outside your tracks, with an excluded word or a senior title, asking more
  // years than you target, or a role outside your markets (Other included) is not worth a new company slot
  const why = !trackOf(d.title).length ? 'off-track' : excludedTitle(d.title) ? 'excluded title' : seniorHold(d.title, Object.keys(CFG.tracks)) ? 'senior title'
    : snippetYears(d.snippet) > CFG.max_years_required ? `${snippetYears(d.snippet)}+ years` : d.market === 'Other' ? (d.market_note || 'outside your markets').replace(/\.$/, '')
    : (!d.market && !bd) ? 'location not shown' : '';
  if (why && !(c && c.source === 'targets' && !['off-track', 'excluded title', 'senior title'].includes(why))) {
    stats.discovery_off_track = (stats.discovery_off_track || 0) + 1;
    if (!c) discSkipped.push(`${d.company} (${d.title}: ${why}, ${d.link})`);
    continue;
  }
  const nameKey = 'name:' + normName(d.company);
  // sponsor-v1: a new UK company is added only when it is a licensed Skilled Worker sponsor (Yes)
  if (!c && spOn && spMarkets.includes(d.market)) {
    const sp = sponsorOf(d.company);
    if (!sp || sp.status !== 'Yes') {
      stats.discovery_not_sponsor = (stats.discovery_not_sponsor || 0) + 1;
      discSponsor.push(holdRow(d.company, d.title, 'intake', (sp && sp.status === 'Check' ? `Discovery: not added, UK sponsor unclear, confirm (${sp.why}).` : `Discovery: not a UK licensed sponsor (${sp ? sp.why : 'not checked'}).`) + ' ' + d.link, '', cleanLink(d.link)));
      continue;
    }
  }
  if (!c) {
    const sector = sectorOf([d.title, d.snippet].join('. '));
    c = { company: d.company, company_from: d.company_from || 'result', tc_name: '', tc_status: '', domain: '', key: nameKey, market: d.market || '', market_rank: d.market ? rankOfMarket(d.market) : 98, order: 10000 + pending.length,
      tracks: trackOf(d.title), careers_page: '', _links: [], hiring_contacts: [], startup: false, sector, favoured: favouredSector(sector) ? 1 : 0,
      linkedin_name: d.company, discovered: [], source: 'discovery', first: true, never: false, due: true, last_ms: 0 };
    byKey.set(nameKey, c); pending.push(c);
  } else if (c.source === 'discovery') {
    for (const t of trackOf(d.title)) if (!c.tracks.includes(t)) c.tracks.push(t);
  }
  c.discovered = c.discovered || [];
  if (!c.discovered.some(x => canonUrl(x.link) === k)) c.discovered.push(d);
}

const holds = [];
const ready = [];
// score-v12: the daily board check
let bc = { hot: [], expired: [], summary: '' };
try { bc = $('Board Check').first().json || bc; } catch (e) {}
const hotBy = new Map();
for (const h of bc.hot || []) for (const n of h.companies || []) hotBy.set(normName(n), h);
const boardRead = new Set(bc.board_read || []);   // score-v23: companies whose board or careers site list the check read today
if (bc.summary) holds.push(holdRow('(board check)', '', 'intake', bc.summary, ''));
holds.push(...(SP.holds || []), ...discSponsor);
// score-v42: one Holds line when the IND register copy is missing or older than nl_sponsor.max_age_days
if (nlOn && NLS.nl_register && NLS.nl_register.stale) holds.push(holdRow('(nl sponsor)', '', 'sponsor', `NL register: ${NLS.nl_register.source === 'none' ? 'no copy (' + (NLS.nl_register.note || 'not read') + '): Netherlands roles get -15 until it is read' : `copy last read on ${NLS.nl_register.read_on || '?'} (${NLS.nl_register.age_days} days ago): ${NLS.nl_register.note || 'check ind.nl'}`}`, '', ''));
if ((bc.expired || []).length && !(CFG.board_check || {}).mark_expired) holds.push(holdRow('(board check)', '', 'intake',
  'No longer on their board (Status not changed: mark_expired is off): ' + bc.expired.map(e => `ID ${e.id} ${e.company}, ${e.role} (${e.job_id})`).join('; ') + '.', ''));
for (const c of pending) {
  const seenLinks = new Set();
  c.job_links = [];
  for (const u of c._links) {
    const k = canonUrl(u);
    if (seenLinks.has(k)) continue;
    seenLinks.add(k); stats.job_links_in++;
    if (handledLinks.has(k)) { stats.job_links_already_handled++; continue; }
    c.job_links.push(u);
  }
  delete c._links;
  if (c.focus_out) continue;
  c.hiring_contacts = [...new Set(c.hiring_contacts.map(u => 'https://www.linkedin.com/in/' + handleOf(u)))];
  c.discovered = c.discovered || [];
  const nk = normName(c.company);
  if (suppressed.has(c.key) || suppressed.has('name:' + nk) || (c.domain && suppressed.has('domain:' + c.domain))) { stats.suppressed_companies++; continue; }
  if (c.never) { stats.skipped_parked++; continue; }
  // sponsor-v1: the company's UK sponsor result goes with it (Filter Postings holds its UK roles unless it is Yes). A UK
  // company that is not a licensed sponsor is not researched, unless you added a Job Link for it.
  c.sponsor = spOn ? sponsorOf(c.company) : null;
  c.nl_sponsor = c.market === nlMarket ? nlOf(c.company) : null;   // score-v42
  if (c.nl_sponsor && c.nl_sponsor.status === 'No' && c.source === 'targets' && !c.job_links.length) { stats.skipped_not_nl_sponsor = (stats.skipped_not_nl_sponsor || 0) + 1; continue; }
  if (c.sponsor && c.sponsor.status === 'No' && spMarkets.includes(c.market) && c.source === 'targets' && !c.job_links.length) { stats.skipped_not_sponsor = (stats.skipped_not_sponsor || 0) + 1; continue; }
  if (skipCompany.has(nk)) {
    stats.suppressed_companies++;
    if (c.job_links.length || c.discovered.length) holds.push(holdRow(c.company, '', 'intake', `Not researched: a Pipeline row for this company is ${skipCompany.get(nk)} (skip_company_statuses, last ${CFG.skip_company_days} days).`, c.domain, c.job_links[0] || ''));
    continue;
  }
  // one active role per company: the active rows, the limit, and held roles that can come back
  const pc0 = pipeByCompany.get(nk) || { links: [], roles: [] };
  c.active_rows = (activeByCompany.get(nk) || []).sort((a, b) => Number(a.id) - Number(b.id));
  c.active_limit = activeLimit(c.company);
  c.revive_links = [...new Set([...(c.active_rows.length < c.active_limit ? heldForActive.get(nk) || [] : []), ...(heldForCap.get(nk) || [])])].filter(l => !pc0.links.includes(l));
  // score-v11: the agent's own Job Link (a discovery row) is a discovered role, read only when the company is due
  if (c.agent_row && c.job_links.length) {
    const links = c.job_links; c.job_links = [];
    stats.job_links_in -= links.length;
    if (c.due) for (const u of links) if (!c.discovered.some(x => canonUrl(x.link) === canonUrl(u)))
      c.discovered.push({ company: c.company, title: '(Job Link the agent added)', link: u, location: '', snippet: '', date_ms: null, market: '', board: (boardOf(u) || [hostOf(u)])[0], from_targets: true });
  }
  const hotRoles = (hotBy.get(nk) || {}).roles || [];
  // score-v23 (research load): a recheck (not To research) is skipped for a target whose board or careers site the daily check
  // read today with no new matching role (board_quiet_skip), and for a company the job sources added that has no Tier A row
  // (source_rows_recheck off). Google-only targets keep the recheck_after_days cycle.
  if (c.due && !c.first && c.source === 'targets' && !hotRoles.length) {
    const RL = CFG.research_load || {};
    if (RL.board_quiet_skip !== false && boardRead.has(nk)) { c.due = false; stats.skipped_board_quiet = (stats.skipped_board_quiet || 0) + 1; }
    else if (RL.source_rows_recheck === false && c.source_row && !(pipeByCompany.get(nk) || {}).tier_a) { c.due = false; stats.skipped_source_row = (stats.skipped_source_row || 0) + 1; }
  }
  if (hotRoles.length) { c.due = true; c.board_hot = hotRoles; stats.board_check_companies = (stats.board_check_companies || 0) + 1; }
  const fresh = c.job_links.length + c.discovered.filter(d => !d.from_targets).length + c.revive_links.length > 0;
  if (!c.due && !fresh) { stats.skipped_recent++; continue; }
  if (c.revive_links.length) stats.held_roles_back = (stats.held_roles_back || 0) + c.revive_links.length;
  if (c.due && c.source === 'targets') stats.targets_due++;
  c.pinned_only = !c.due;                  // researched recently: only the new Job Links and discovered roles
  const pc = pipeByCompany.get(nk) || { links: [], roles: [] };
  c.tracked_links = pc.links;
  c.tracked_roles = pc.roles;
  c.held_links = heldByCompany.get(nk) || [];
  c.retry_links = retryByCompany.get(nk) || {};
  ready.push(c);
}
// new companies from discovery: freshest first, capped per run
// score-v10: discovery never takes more than 30% of a run's places
const discCap = Math.min((CFG.discovery || {}).max_companies_per_run || 0, Math.floor(CFG.caps.daily_company_cap * 0.3));
const newest = c => Math.max(0, ...c.discovered.map(d => d.date_ms || 0));
const discReady = ready.filter(c => c.source === 'discovery').sort((a, b) => a.market_rank - b.market_rank || newest(b) - newest(a));
const discTake = new Set(discReady.slice(0, discCap));
const kept = ready.filter(c => c.source !== 'discovery' || discTake.has(c));
// order (score-v10): your Job Links and roles coming back first; then To research and discovered roles (your own companies
// before discovery's on a tie); then companies due a recheck
// score-v12: then companies with a new role on their board (daily board check)
// E (2 Dec 2026): then never-researched To research rows (market priority, then the oldest added first: the sheet's row order),
// then the overdue rechecks (the oldest Last Researched first, market priority on a tie), then the rest (To research rows the
// agent has researched before). Your Job Links, held roles coming back, board-check hits and discovered roles stay first.
const group = c => (c.job_links.length || c.revive_links.length) ? 0 : (c.board_hot || []).length ? 1
  : (c.discovered.some(d => !d.from_targets) || c.source === 'discovery') ? 2 : c.never_researched ? 3 : (!c.first && c.due) ? 4 : 5;
const mine = c => c.source === 'discovery' ? 1 : 0;
const lastOf = c => Number.isFinite(c.last_ms) ? c.last_ms : 0;   // no Last Researched = the oldest
kept.sort((a, b) => group(a) - group(b) || (group(a) === 4 ? lastOf(a) - lastOf(b) || a.market_rank - b.market_rank
  : group(a) === 3 ? a.market_rank - b.market_rank || a.order - b.order
  : (b.favoured || 0) - (a.favoured || 0) || a.market_rank - b.market_rank || mine(a) - mine(b) || a.last_ms - b.last_ms || a.order - b.order));
// the backlog (Runs backlog_never, backlog_overdue): your Target Companies rows of the run's market(s), whatever the cap
const tRows = pending.filter(c => c.source === 'targets' && !c.never && !c.focus_out);
stats.backlog_never = tRows.filter(c => c.never_researched).length;
stats.backlog_overdue = tRows.filter(c => !c.first && Number.isFinite(c.last_ms) && c.last_ms > 0 && daysAgo(c.last_ms) > recentCut).length;
// Part G: the evening backlog run researches only never-researched and overdue companies (no Job Links, discovery or source roles)
const queue = BACKLOG ? kept.filter(c => c.source === 'targets' && (c.never_researched || (!c.first && c.due))).map(c => ({ ...c, job_links: [], discovered: [], revive_links: [], board_hot: [] })) : kept;
let batch = queue.slice(0, CFG.caps.daily_company_cap);
// C3 (2 Dec 2026): top-up. The candidate list needs target x (1 + candidate_extra) roles. When the carry-over pool (Pipeline rows
// that could be picks now) plus what this run is expected to find falls short, the run takes the next deferred companies (up to
// companies_per_round a round, the focus market or the markets in priority order) and scores more waiting source roles.
const TU = CFG.topup || {}, TGT = appsTarget(), NEED = Math.ceil(TGT * (1 + Number((CFG.daily_picks || {}).candidate_extra ?? 0.5)));
let topupRounds = 0;
{ const todayDay = xlDate(CFG.today), fill = Number((CFG.daily_picks || {}).fill_min_fit || 80);
  const pool = readRows('Read Pipeline').filter(r => inFocus(cellOf(r, 'Market')) && !pickWhy({ status: cellOf(r, 'Status'), applied: cellOf(r, 'Applied Date'), tier: cellOf(r, 'Tier'),
    fit: Number(cellOf(r, 'Fit Score')), market: cellOf(r, 'Market'), sponsor: 'yes', notes: cellOf(r, 'Notes'), role: cellOf(r, 'Role'), salary: cellOf(r, 'Salary (as listed)'),
    posted: (ms => Number.isFinite(ms) ? Math.floor((ms - XL_EPOCH) / 864e5) : 0)(toMs(cellOf(r, 'Posted Date'))), added: (ms => Number.isFinite(ms) ? Math.floor((ms - XL_EPOCH) / 864e5) : 0)(toMs(cellOf(r, 'Date Added'))) }, todayDay, fill)).length;
  const expected = pool + batch.length * Number(TU.yield_per_company || 0.3) + Math.min(srcRoles.length, ((CFG.sources || {}).role_first || {}).max_scored || 15) * Number(TU.yield_per_role || 0.4);
  stats.candidate_pool = pool; stats.candidates_needed = NEED;
  if (TU.enabled && !BACKLOG && !lightRun() && expected < NEED) {
    const maxR = TGT >= 20 ? Number(TU.rounds_big || 3) : Number(TU.rounds || 2), per = Number(TU.companies_per_round || 8);
    const rest = queue.slice(batch.length).filter(c => c.source === 'targets' && c.due).sort((a, b) => a.market_rank - b.market_rank || group(a) - group(b) || lastOf(a) - lastOf(b));
    let exp = expected;
    while (topupRounds < maxR && exp < NEED && rest.length) {
      topupRounds++;
      const add = rest.splice(0, per).map(c => ({ ...c, topup: topupRounds }));
      batch = batch.concat(add);
      exp += add.length * Number(TU.yield_per_company || 0.3) + Number(TU.roles_per_round || 6) * Number(TU.yield_per_role || 0.4);
    }
  }
}
stats.topup_rounds = topupRounds;
// auto-fill: an empty Website Domain or Careers Page gets one Google search, once per company (Holds / Notes remember it)
const AF = CFG.autofill || {};
// score-v20: a company whose Careers Platform names a site the agent reads needs no search for its Careers Page
const needCareers = c => !c.careers_page && !(c.careers_platform && !/^google only/i.test(c.careers_platform));
if (AF.enabled) batch.filter(c => c.source === 'targets' && (!c.domain || needCareers(c))
  && !autofillTried.has(normName(c.company)) && !/filled by agent/i.test(c.tc_notes || ''))
  .slice(0, AF.max_per_run || 0).forEach(c => { c.autofill = { need_domain: !c.domain, need_careers: needCareers(c) }; });
const deferred = queue.filter(c => !batch.some(b => b.key === c.key && b.company === c.company));
stats.deferred_by_cap = deferred.filter(c => c.source !== 'discovery').length;
if (stats.deferred_by_cap) holds.push(holdRow('(batch)', '', 'intake',
  `Deferred by daily_company_cap (${CFG.caps.daily_company_cap}): ${stats.deferred_by_cap} companies wait for a later run: ` +
  deferred.filter(c => c.source !== 'discovery').map(d => d.company).slice(0, 30).join(', ') + (stats.deferred_by_cap > 30 ? ' ...' : ''), ''));
// discovered companies not researched this run: added to Target Companies as To research (their link is kept)
const notNow = discReady.filter(c => !batch.includes(c));
// max_added_per_run counts every new row: the discovered companies researched now, then To research rows (score-v10).
// A To research row needs a market (the board is read only when it is researched; a board link with no location shown waits)
const researchedNew = batch.filter(c => c.source === 'discovery').length;
const addable = notNow.filter(c => c.market && c.market !== 'Other' && !agencyWhy(c.company, '', ''));   // 20 Nov 2026: never an agency
const toAdd = T.add_discovered ? addable.slice(0, Math.max(0, (T.max_added_per_run || 0) - researchedNew)) : [];
const targets_new = toAdd.map(c => ({ company: c.company, market: c.market, tracks: c.tracks, discovered: c.discovered, researched: false }));
const listed = notNow.filter(c => !toAdd.includes(c));
holds.push(...(disc.holds || []));
if (discSkipped.length) holds.push(holdRow('(discovery)', '', 'intake', `Found by discovery, not added (not worth a company slot): ` + discSkipped.slice(0, 15).join('; ') + '.', ''));
if (listed.length) holds.push(holdRow('(discovery)', '', 'intake',
  `Found by discovery, not researched or added this run (caps, or a board link with no location shown: it is read when researched): ` + listed.map(c => `${c.company} (${c.discovered[0].title}, ${c.discovered[0].link})`).slice(0, 15).join('; ') + '.', ''));
// ---------- score-v22: role-first (roles from the job sources) ----------
// Each role is checked on its own first (track, title rules, SDR/BDR, senior, market, freshness, US residence, the UK sponsor
// check, the company's active role); the rest are ranked like Pipeline rows (srcPriority: SALES last, estimated tier, tech or
// start-up company, track priority, newest) and the best RF.max_scored are researched from their own text. A role at a company
// researched today joins that company; any other gets its own item (role_first: no board guesses, no Google job search; its
// contacts come from the job poster first). The rest wait ("Not scored today") in sources_state.json.
const rfItems = [], rfWaiting = [];
if (topupRounds) RF = { ...RF0, max_scored: (RF0.max_scored || 15) + topupRounds * Number(TU.roles_per_round || 6) };   // C3: more waiting roles scored in a top-up
const rf = { found: srcRoles.length, passed: 0, chosen: 0, waiting: 0, skipped: {} };
if (RF.enabled && srcRoles.length) {
  const bumpRf = k => { rf.skipped[k] = (rf.skipped[k] || 0) + 1; };
  const holdR = (d, stage, reason) => {
    const k = canonUrl(d.link);
    if ((heldByCompany.get(normName(d.company)) || []).includes(k)) return;
    holds.push(holdRow(d.company, d.title, stage, `${reason} ${cleanLink(d.link)}`, '', cleanLink(d.link)));
  };
  const cands = [];
  for (const d of srcRoles) {
    // 2 Dec 2026 (Part B): a role outside the focus market waits (sources_state.json), unhandled, for a later run
    if (FOCUS && d.market && normMarket(d.market) !== FOCUS && !(clean(d.location) && marketInfo(d.location, /remote/i.test(d.location)).market === FOCUS)) {
      bumpRf('other market (focus ' + FOCUS + ')'); rfWaiting.push({ ...d, description: String(d.description || '').slice(0, 4000), waiting_since: d.waiting_since || CFG.today }); continue; }
    d.company = aliasOf(d.company, targetNames);
    if (isAggregator(d.company)) { bumpRf('job aggregator'); continue; }
    const nk = normName(d.company);
    if ([d.link, d.li_link].filter(Boolean).some(u => handledLinks.has(canonUrl(u)))) { bumpRf('already in Pipeline or Holds'); continue; }
    const tc = byKey.get('name:' + nk);
    if (suppressed.has('name:' + nk) || (tc && (suppressed.has(tc.key) || (tc.domain && suppressed.has('domain:' + tc.domain))))) { bumpRf('suppressed'); continue; }
    if (tc && tc.never) { bumpRf('company parked'); continue; }
    if (skipCompany.has(nk)) { bumpRf('company rejected'); holdR(d, 'intake', `Not scored: a Pipeline row for this company is ${skipCompany.get(nk)} (skip_company_statuses, last ${CFG.skip_company_days} days).`); continue; }
    const track = titleTrack(d.title, Object.keys(CFG.tracks), tc ? tc.sector : '');
    if (!track) { bumpRf('off-track'); continue; }
    if (excludedTitle(lc(d.title))) { bumpRf('excluded title'); continue; }
    if (sdrTitle(d.title)) { bumpRf('SDR/BDR'); holdR(d, 'filter', 'SDR/BDR excluded.'); continue; }
    const sen = seniorHold(d.title, Object.keys(CFG.tracks));
    if (sen) { bumpRf('senior title'); holdR(d, 'filter', sen + '.'); continue; }
    const mi = clean(d.location) ? marketInfo(d.location, /remote/i.test(d.location)) : { market: d.market || '' };
    let market = mi.market || d.market || '';
    // 29 Nov 2026: no usable location -> the job's own text (title, then "Location: ..." in the description); a location the
    // source gives that is none of your markets (Paris, Stuttgart) is outside your markets, not "unknown"
    if (!market && !clean(d.location)) { const tm = textMarket(d.title, d.description); if (tm) { market = tm.market; d.location = tm.market === 'Remote' ? 'Remote' : tm.market; d.location_note = `Location from the ${tm.where}: ${tm.market}.`; bumpRf('location from text'); } }
    if (!market && clean(d.location)) { bumpRf('outside your markets'); continue; }
    if (!market) { bumpRf('location unknown'); holdR(d, 'filter', 'Location unknown: the source gives no job location.'); continue; }
    if (market === 'Other') { bumpRf('outside your markets'); continue; }
    if (FOCUS && market !== FOCUS) { bumpRf('other market (focus ' + FOCUS + ')'); rfWaiting.push({ ...d, description: String(d.description || '').slice(0, 4000), waiting_since: d.waiting_since || CFG.today }); continue; }
    if (d.date_ms == null || !d.date_trusted) { bumpRf('date unknown'); holdR(d, 'filter', `Date unknown: check yourself (${d.date_source || 'no date shown'}).`); continue; }
    if ((CFG.started_ms - d.date_ms) / 864e5 > CFG.freshness_days) { bumpRf('too old'); holdR(d, 'filter', `Too old (posted ${new Date(d.date_ms).toISOString().slice(0, 10)}).`); continue; }
    if (mi.us_residence) { bumpRf('US residence'); holdR(d, 'eligibility', mi.note || 'Needs US residence.'); continue; }
    const authQ = (mi.auth_check || market === 'Remote') ? workAuthNeeded(d.title + '. ' + (d.description || ''), 'US', { noSponsor: !mi.auth_check }) : '';
    if (authQ) { bumpRf('US residence'); holdR(d, 'eligibility', `Needs US residence (US work authorisation): "${authQ}"`); continue; }
    if (spOn && spMarkets.includes(market)) {
      const txt = d.title + '. ' + (d.description || '');
      const noSp = (SPC.no_sponsorship_patterns || []).map(x => txt.match(new RegExp(x, 'i'))).find(Boolean);
      if (noSp) { bumpRf('UK: no sponsorship'); holdR(d, 'eligibility', `UK: no sponsorship ("${clean(noSp[0]).slice(0, 80)}").`); continue; }
      const sp = sponsorOf(d.company);
      if (!sp || sp.status !== 'Yes') { bumpRf('UK sponsor'); holdR(d, 'sponsor', sp && sp.status === 'Check' ? `UK: sponsor unclear, confirm (${sp.why}).` : `UK: not a licensed sponsor (${sp ? sp.why : 'not checked'}).`); continue; }
    }
    // score-v42: a Netherlands role at an employer not on the IND register of recognised sponsors
    if (market === nlMarket) { const nl = nlOf(d.company); if (nl && nl.status === 'No') { bumpRf('NL sponsor'); holdR(d, 'sponsor', `NL: employer not an IND recognised sponsor (${nl.why}).`); continue; } }
    // score-v23: before choosing, the company's own board date (daily board check) and the checks its text allows (years,
    // language, US residence), so the roles chosen for scoring reach the model
    const bh = srcBoardHit(d, market, (bc.board_titles || {})[nk]);
    if (bh && bh.posted && (CFG.started_ms - Date.parse(bh.posted + 'T00:00:00Z')) / 864e5 > CFG.freshness_days) {
      bumpRf('too old (board date)'); holdR(d, 'filter', `Too old: ${d.company}'s own board says first published ${bh.posted} (${bh.url || bh.id}).`); continue;
    }
    const tc0 = srcTextCheck(d, market);
    if (tc0) { bumpRf(tc0.key); holdR(d, tc0.stage, tc0.reason); continue; }
    // C3: a UK agency posting, and a plain Manager title at a consulting target, are held before choosing
    const agW = agencyWhy(d.company, d.title, d.description);
    if (agW && market === 'UK') { bumpRf('recruitment agency'); holdR(d, 'filter', `Recruitment agency: employer unknown (${agW}).`); continue; }
    const cmW = consultingManager(d.title, tc ? tc.sector : sectorOf(d.title + '. ' + String(d.description || '').slice(0, 1500)), d.description);
    if (cmW) { bumpRf('manager level'); holdR(d, 'filter', cmW); continue; }
    const act = activeByCompany.get(nk) || [];
    if (act.length >= activeLimit(d.company)) { bumpRf('active role'); holdR(d, 'filter', activeReason(d.company, act.map(a => a.id)) + ' Not scored.'); continue; }
    if (((pipeByCompany.get(nk) || {}).roles || []).includes(normRole(d.title))) { bumpRf('same role in Pipeline'); continue; }
    const sector = tc ? tc.sector : sectorOf(d.title + '. ' + String(d.description || '').slice(0, 1500));
    cands.push({ d, track, market, company: d.company, title: d.title, description: d.description || '', date_ms: d.date_ms, sector,
      startup: tc ? tc.startup : false, favoured: tc ? tc.favoured : (favouredSector(sector) ? 1 : 0), room: activeLimit(d.company) - act.length, reposted: !!d.reposted });
  }
  rf.passed = cands.length;
  cands.sort(srcPriority);
  // the best max_scored, at most the company's free active-role places each (the rest of a company's roles wait)
  // A role is scored only from its full text: one with only its alert email's card is chosen only while Apify's details actor
  // has places left this run (it needs a LinkedIn link); the others wait until a later run can read them (LinkedIn's job
  // pages, Apify's budget), as "no job description yet". A model given only a card scores skills and domain at 0.
  let plan = {};
  try { plan = $('Plan Sources').first().json.plan || {}; } catch (e) { plan = {}; }
  let detailsLeft = srcDetailsSlots(plan).n;
  const perCo = new Map(), chosen = [], reserve = [];
  rf.no_text = 0;
  const inBatchCo = nk => batch.some(b => normName(b.company) === nk);
  cands.forEach((c, i) => {
    const nk = normName(c.company), n = perCo.get(nk) || 0;
    const text = srcHasText(c.d), viaDetails = !text && !!c.d.li_link && detailsLeft > 0;
    c.rank = i + 1;
    if (chosen.length < (RF.max_scored || 15) && n < Math.max(1, c.room) && (text || viaDetails)) { perCo.set(nk, n + 1); chosen.push(c); if (viaDetails) detailsLeft--; return; }
    // score-v23: the next few with their text are kept in reserve: Role Details Done scores them in place of a chosen role
    // that drops out before scoring (no text after Apify details, or its text fails the checks)
    if (chosen.length >= (RF.max_scored || 15) && reserve.length < (RF.reserve || 0) && text && !n && !inBatchCo(nk) && !reserve.some(r => normName(r.company) === nk)) { reserve.push(c); return; }
    const noText = !text && !viaDetails && chosen.length < (RF.max_scored || 15);
    if (noText) rf.no_text++;
    rfWaiting.push({ ...c.d, description: String(c.d.description || '').slice(0, 4000), waiting_since: c.d.waiting_since || CFG.today });
    holds.push(holdRow(c.company, c.title, 'not scored', (noText   // score-v23: every run; Build Run Output updates a listed role's row in place
      ? `Not scored today: no job description yet (only the alert email's card; ${c.d.li_link ? 'Apify details had no places left' : 'its page could not be read'}). Tried again on later runs while within ${CFG.freshness_days} days; open the link if it interests you.`
      : `Not scored today: ranked ${i + 1} of ${cands.length} (the best ${RF.max_scored || 15} a run are scored). Tried again on later runs while within ${CFG.freshness_days} days.`) + ` ${cleanLink(c.d.link)}`, '', cleanLink(c.d.link)));
  });
  rf.chosen = chosen.length; rf.waiting = rfWaiting.length; rf.reserve = reserve.length;
  // into the run: a company researched today takes the role with it; any other gets a role-first item
  const byNk = new Map();
  for (const c of [...chosen, ...reserve]) {
    const isRes = reserve.includes(c);
    const nk = normName(c.company), d = { ...c.d, role_first: true, market: c.market, rf_rank: c.rank, rf_of: cands.length };
    const inBatch = isRes ? null : batch.find(b => normName(b.company) === nk);
    if (inBatch) { inBatch.discovered = [...(inBatch.discovered || []), d]; if (!inBatch.tracks.includes(c.track)) inBatch.tracks.push(c.track); rf.joined = (rf.joined || 0) + 1; continue; }
    if (byNk.has(nk)) { const it = byNk.get(nk); it.discovered.push(d); if (!it.tracks.includes(c.track)) it.tracks.push(c.track); continue; }
    const tc = byKey.get('name:' + nk);
    const pc = pipeByCompany.get(nk) || { links: [], roles: [] };
    const base = tc && tc.source === 'targets' ? { ...tc, job_links: [], revive_links: [], board_hot: [] }
      : { company: c.company, company_from: 'source', tc_name: '', tc_status: '', domain: '', key: 'name:' + nk, market: c.market, market_rank: rankOfMarket(c.market), order: 20000 + rfItems.length,
        tracks: [], careers_page: '', job_links: [], hiring_contacts: [], startup: false, sector: c.sector, favoured: c.favoured, linkedin_name: c.company, source: 'discovery',
        first: true, never: false, due: true, last_ms: 0, revive_links: [] };
    const it = { ...base, role_first: true, pinned_only: true, discovered: [d], tracks: [...new Set([...(base.tracks || []), c.track])], rf_reserve: isRes,
      sponsor: spOn ? sponsorOf(c.company) : null, nl_sponsor: c.market === nlMarket ? nlOf(c.company) : null, active_rows: (activeByCompany.get(nk) || []).sort((a, b) => Number(a.id) - Number(b.id)), active_limit: activeLimit(c.company),
      tracked_links: pc.links, tracked_roles: pc.roles, held_links: heldByCompany.get(nk) || [], retry_links: retryByCompany.get(nk) || {} };
    delete it._links; delete it.autofill;
    byNk.set(nk, it); rfItems.push(it);
  }
  // a company the run now researches role-first is not also added as To research
  for (let i = targets_new.length - 1; i >= 0; i--) if (byNk.has(normName(targets_new[i].company))) targets_new.splice(i, 1);
  const skipTxt = Object.entries(rf.skipped).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
  holds.push(holdRow('(role-first)', '', 'intake', `Role-first: ${rf.found} roles from the job sources; ${rf.passed} passed the checks${skipTxt ? ` (not passed: ${skipTxt})` : ''}; ` +
    `${rf.chosen} chosen for scoring${rf.reserve ? ` (and ${rf.reserve} in reserve)` : ''}${rf.no_text ? ` (${rf.no_text} others with no job description yet wait)` : ''} (${rfItems.length} companies of their own${rf.joined ? `, ${rf.joined} joined a company researched today` : ''}), ${rf.waiting} wait for a later run.`, ''));
}
stats.role_first = { ...rf, companies: rfItems.length };
stats.companies_in = batch.length;
stats.discovery = disc.stats || {};
// score-v11: every new company discovery brought in, researched now or added to Target Companies as To research
// score-v23: discovery's companies only (role-first companies are counted in role_first.companies)
stats.discovery_new_companies = batch.filter(c => c.source === 'discovery').length + targets_new.filter(t => !t.role_first).length;
const intake = { stats, holds, targets_new, role_first: { waiting: rfWaiting } };
// 27 Nov 2026 pm: a light run researches no company and scores no source role (they stay due / waiting for the next full run)
const LIGHT = lightRun();
if (LIGHT) { intake.light = LIGHT; holds.push(holdRow('(light run)', '', 'intake', `Light run: ${batch.length} companies and ${rfItems.length} source roles left for the next full run. ${LIGHT}.`, '')); }
const all = LIGHT ? [] : [...batch, ...rfItems];
if (!all.length) return [{ json: { sentinel: true, _intake: intake } }];
return all.map((c, i) => ({ json: i === 0 ? { ...c, _intake: intake } : c }));
