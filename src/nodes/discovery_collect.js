// DISCOVERY, step 2: collect the results, drop duplicates and pages that are not job postings.
//@helpers
const builds = $('Build Discovery Searches').all().map(i => i.json);
const seen = new Set();
const results = [];
let raw = 0;
const dropped = { linkedin: 0, board_front_page: 0, listing_page: 0, duplicate: 0 };   // score-v10: reported in the Runs row's discovery stats
$input.all().forEach((it, i) => {
  const b = builds[i] || {};
  for (const o of ((it.json || {}).organic || [])) {
    raw++;
    const gr = googleRedirect(o.link);   // 21 Nov 2026: a Google redirect gives its real link; an opaque one is not a posting
    if (gr === '') { dropped.google_redirect = (dropped.google_redirect || 0) + 1; continue; }
    const link = String(gr || o.link || '');
    if (/linkedin\.com/i.test(link)) { dropped.linkedin++; continue; }                 // LinkedIn is not used for discovery
    if (boardOf(link) && !boardPostingId(link)) { dropped.board_front_page++; continue; }  // a board's front page, not one job
    if (/\/(search|jobs)\/?(\?|$)|\/jobs-in-|\/browse/i.test(link) && !/\d{5,}/.test(link)) { dropped.listing_page++; continue; } // search/list pages
    if (!boardPostingId(link) && listingPage(o.title, link)) { dropped.listing_page++; continue; }  // listing headings (score-v7)
    const id = boardPostingId(link);
    const k = id ? id.join(':') : canonUrl(link);     // the same job under two links (".../j/ID/" and ".../j/ID/apply/") counts once
    if (seen.has(k)) { dropped.duplicate++; continue; }
    seen.add(k);
    results.push({ n: results.length + 1, title: clean(o.title), snippet: clean(o.snippet), link: cleanLink(link), date: o.date || '', market: b.market, board: hostOf(link) });
  }
});
return [{ json: { results: results.slice(0, 60), raw, dropped, searches: builds.filter(b => b.q).length } }];
