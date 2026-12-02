// DAILY BOARD CHECK, step 1 (score-v12): one request per public job board (Greenhouse, Ashby, Lever, Workable, Pinpoint,
// SmartRecruiters) of your
// Target Companies (Careers Page or Job Link) and of your Shortlisted Pipeline rows. The boards' own APIs are free and
// need no Google search. Parked and suppressed companies are left out.
// score-v20: companies' own careers sites (Careers Platform / Careers Board, or a Careers Page link to a system) are listed
// in the first item's careers_sites; Board Check reads them with the careers-site readers.
//@helpers
//@careers
const BC = CFG.board_check || {};
const started = Date.now();
// B7: the postings seen on Pinpoint boards in earlier checks (boards_seen.json, read by Read Board Seen)
let seen = {};
try { const b = ($input.first() || {}).binary; if (b && b.data) seen = JSON.parse((await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8')) || {}; } catch (e) { seen = {}; }
if (!BC.enabled) return [{ json: { url: '', started, seen, careers_sites: [] } }];
const E = CFG.endpoints;
const kinds = BC.boards || [];
const suppressed = new Set(readRows('Read Suppression').filter(r => lc(cellOf(r, 'Type')) === 'company').map(r => normName(cellOf(r, 'Value'))));
const boards = new Map();
const addBoard = (u, company, why, given) => {
  const b = given || boardOf(String(u || ''));
  if (!b || !kinds.includes(b[0])) return;
  // score-v23: SmartRecruiters company names are case-sensitive (a lower-case name lists nothing), as in Build Job Requests
  const slug = b[0] === 'smartrecruiters' ? b[1] : lc(b[1]), key = b[0] + ':' + lc(b[1]);
  if (!boards.has(key)) boards.set(key, { ats: b[0], slug, companies: [], for_expiry: false });
  const x = boards.get(key);
  if (company && !x.companies.includes(company)) x.companies.push(company);
  if (why === 'expiry') x.for_expiry = true;
};
const sites = new Map();   // score-v20: careers sites, by platform and board
const addSite = (site, company, why) => {
  if (!site || site.platform === 'google only' || !BC.careers_sites || (CFG.careers_sites || {}).enabled === false) return;
  const key = site.platform + ':' + lc(site.board) + (site.only ? ' for ' + lc(site.only) : '');
  if (!sites.has(key)) sites.set(key, { ats: site.platform, slug: site.board, site, companies: [], for_expiry: false });
  const x = sites.get(key);
  if (company && !x.companies.includes(company)) x.companies.push(company);
  if (why === 'expiry') x.for_expiry = true;
};
const BOARD_KINDS = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'pinpoint'];
for (const r of readRows('Read Target Companies')) {
  const company = cellOf(r, 'Company');
  if (!company || suppressed.has(normName(company))) continue;
  if ((CFG.targets.never || []).some(x => lc(x) === lc(cellOf(r, 'Status')))) continue;
  if (!inFocus(cellOf(r, 'Market'))) continue;   // 2 Dec 2026 (Part B): a focused run checks that market's companies only
  for (const u of [cellOf(r, 'Careers Page'), ...String(cellOf(r, 'Job Link', 'Job Links') || '').split(/[\s,;|]+/)]) addBoard(u, company, 'target');
  const plat = lc(clean(cellOf(r, 'Careers Platform'))), brd = clean(cellOf(r, 'Careers Board'));
  if (BOARD_KINDS.includes(plat) && brd) addBoard('', company, 'target', [plat, brd]);
  const st = careersSiteOf(plat, brd, cellOf(r, 'Careers Page'));
  addSite(st, company, 'target');
  // 21 Nov 2026: a job-system reader with a browser fallback ([browser fallback: <list address>] in Notes) stays first; the
  // browser reader also reads the fallback list each morning, and Board Check uses it only when the job system blocks
  const fb = (String(cellOf(r, 'Notes') || '').match(/\[browser fallback: ([^\]\s]+)\]/) || [])[1];
  if (st && fb && st.platform !== 'browser') { const x = sites.get(st.platform + ':' + lc(st.board) + (st.only ? ' for ' + lc(st.only) : '')); if (x) x.fallback = fb; }
}
// Shortlisted rows: their board is read to see whether the posting is still listed
for (const r of readRows('Read Pipeline')) {
  if (lc(cellOf(r, 'Status')) !== 'shortlisted') continue;
  const jid = String(cellOf(r, 'Job ID') || '').split(':');
  if (jid.length >= 3 && kinds.includes(jid[0])) {
    const key = jid[0] + ':' + lc(jid[1]);
    if (!boards.has(key)) boards.set(key, { ats: jid[0], slug: lc(jid[1]), companies: [], for_expiry: true });
    boards.get(key).for_expiry = true;
  } else if (jid.length >= 3 && CAREERS_READERS[jid[0]]) continue;   // careers sites list only part of their jobs (your markets, a few pages): no expiry from them
  else for (const u of [cellOf(r, 'Job Link'), cellOf(r, 'Apply Link')]) addBoard(u, '', 'expiry');
}
const out = [...boards.values()].map(b => {
  const s = encodeURIComponent(b.slug);
  // the light lists (no job descriptions where the board allows it): IDs, titles, places and first-published dates are enough
  const url = b.ats === 'greenhouse' ? `${E.greenhouse}/${s}/jobs`
    : b.ats === 'lever' ? `${E.lever}/${s}?mode=json`
    : b.ats === 'ashby' ? `${E.ashby}/${s}`
    : b.ats === 'pinpoint' ? E.pinpoint.replace('{slug}', s)
    : b.ats === 'smartrecruiters' ? `${E.smartrecruiters}/${s}/postings?limit=100`
    : `${E.workable}/${s}`;
  return { json: { ...b, url, started } };
});
const careers_sites = [...sites.values()];
if (out.length) Object.assign(out[0].json, { seen, careers_sites });
return out.length ? out : [{ json: { url: '', started, seen, careers_sites } }];
