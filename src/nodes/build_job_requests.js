// FIND ROLES, step 1: which pages to read.
//  - Public job boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Pinpoint): from a board link in
//    Careers Page or Job Link, otherwise a slug guessed from the domain or company name.
//  - Each Job Link on any other site (not LinkedIn): the page itself, read for its schema.org JobPosting data.
//  - score-v20: the company's own careers site (Workday, Oracle, SuccessFactors, Phenom, Eightfold, iCIMS, Teamtailor,
//    Avature, amazon.jobs, Radancy and other sites with schema.org job data), from the Careers Platform / Careers Board
//    columns or a Careers Page link to one of them. Parse Jobs reads it with the careers-site readers.
//  LinkedIn Job Links, and pages that cannot be read, are looked up through Google later.
//@helpers
//@careers
const c = $('Auto-fill Results').first().json;
const E = CFG.endpoints;
const reqs = [];
const boards = new Set();
let realBoards = 0;   // boards other than one auto-fill found (that one is still unconfirmed)
const board = (ats, slug, how) => {
  slug = String(slug || '');
  if (ats !== 'smartrecruiters') slug = slug.toLowerCase();
  if (!slug || boards.has(ats + ':' + lc(slug))) return;
  boards.add(ats + ':' + lc(slug));
  if (how !== 'auto-fill') realBoards++;
  const s = encodeURIComponent(slug);
  const url = ats === 'greenhouse' ? `${E.greenhouse}/${s}/jobs?content=true`
    : ats === 'lever' ? `${E.lever}/${s}?mode=json`
    : ats === 'ashby' ? `${E.ashby}/${s}?includeCompensation=true`
    : ats === 'workable' ? `${E.workable}/${s}?details=true`
    : ats === 'pinpoint' ? E.pinpoint.replace('{slug}', s)
    : `${E.smartrecruiters}/${s}/postings?limit=100`;
  reqs.push({ json: { kind: 'board', ats, slug, how, url } });
};
// score-v20: a board platform named in the Careers Platform column (a board the detector found behind the company's page)
const colPlat = lc(clean(c.careers_platform || '')), colBoard = clean(c.careers_board || '');
if (['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'pinpoint'].includes(colPlat) && colBoard) board(colPlat, colBoard, 'careers platform');
// the company's own careers site, read by Parse Jobs with the careers-site readers (this item's own request goes nowhere)
// score-v22: a role-first company is read only from its roles' own links (and a board its row names): no careers site, no guesses
const site = !c.role_first && CFG.careers_sites && CFG.careers_sites.enabled !== false ? careersSiteOf(c.careers_platform, c.careers_board, c.careers_page) : null;
if (site && site.platform !== 'google only') {
  realBoards++;
  reqs.push({ json: { kind: 'careers', ats: site.platform, slug: site.board, how: c.careers_platform ? 'careers platform' : 'careers page', url: '', home: site.page || careersHome(site), site } });
}
const guessFrom = (c.domain ? c.domain.split('.')[0] : c.company);
const guess = lc(guessFrom).replace(/[^a-z0-9]+/g, '');
const guessSR = String(c.company || '').replace(/[^A-Za-z0-9]+/g, '');   // SmartRecruiters ids are usually the company name
const discovered = c.discovered || [];
for (const u of [c.careers_page, ...c.job_links]) { const b = u && boardOf(u); if (b) board(b[0], b[1], u === c.careers_page ? (c.autofill_board === u ? 'auto-fill' : 'careers page') : 'job link'); }
if (c.job_links.some(u => /[?&]gh_jid=\d+/i.test(u))) board('greenhouse', guess, 'gh_jid in job link');
for (const d of discovered) { const b = boardOf(d.link || ''); if (b) board(b[0], b[1], 'discovered link'); }   // a role found on a board: read that board
// guess boards for a normal scan, and to match a LinkedIn link or a discovered role to its original posting
const wantGuess = !c.role_first && (!c.pinned_only || c.job_links.some(isLinkedInJob) || discovered.length);
if (!realBoards && CFG.ats_guess_slugs && guess && wantGuess)
  (CFG.ats_guess_boards || ['greenhouse', 'lever', 'ashby']).forEach(a => board(a, a === 'smartrecruiters' ? guessSR : guess, 'guessed slug'));
for (const u of c.job_links) {
  if (isLinkedInJob(u) && CFG.read_linkedin_pages && linkedInJobId(u)) { reqs.push({ json: { kind: 'linkedin', ats: 'linkedin', slug: '', how: 'job link', url: `${E.linkedin_jobs}/${linkedInJobId(u)}/`, link: u } }); continue; }
  if (boardOf(u) || isLinkedInJob(u) || /[?&]gh_jid=\d+/i.test(u)) continue;
  reqs.push({ json: { kind: 'page', ats: 'page', slug: '', how: 'job link', url: u, link: u } });
}
return reqs.length ? reqs : [{ json: { kind: 'none', ats: 'none', slug: '', how: 'no job board found', url: '' } }];
