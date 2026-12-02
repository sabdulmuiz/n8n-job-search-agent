// DETAILS: some sources list a role without its description (SmartRecruiters' list, discovered roles from
// job boards). For the few that could survive the filter, the full posting is fetched before filtering:
// SmartRecruiters' public posting JSON, or the board's page (its schema.org JobPosting data).
//@helpers
const s = $input.first().json;
const revive = new Set(s.revive_links || []);   // held while another role was active: fresh when first seen
const fresh = p => p.pinned || revive.has(canonUrl(p.url)) || (p.posted_ms != null && daysAgo(p.posted_ms) <= CFG.freshness_days);
const onTrack = p => p.pinned || !!titleTrack(p.title, s.tracks, s.sector) || (sdrTitle(p.title) && (s.tracks || []).includes('SALES'));
const inMarket = p => p.pinned || !clean(p.location) || !!marketOfLocation(p.location, p.remote);
const want = s.postings.map((p, i) => ({ p, i }))
  .filter(({ p }) => p.detail_url && String(p.description || '').length < 400 && fresh(p) && onTrack(p) && inMarket(p))
  .slice(0, 6);   // LinkedIn pages are fetched one company at a time, with the usual pause between companies
// every item carries the company state, so Merge Details always reads this run's data
if (!want.length) return [{ json: { url: '', idx: -1, state: s } }];
return want.map(({ p, i }) => ({ json: { url: p.detail_url, kind: p.detail_kind, idx: i, state: s } }));
