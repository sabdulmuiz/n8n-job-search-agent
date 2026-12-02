// FIND ROLES, Google results (via Serper).
//  - LinkedIn Job Link: Google's copy of the posting gives title, location and a snippet. If the same
//    title is on the company's public board, that posting is used instead (full description, real date).
//  - Fallback search: results that look like job pages. The result date is Google's date for the page.
//@helpers
const s = $('Parse Jobs').first().json;
const queries = $('Build Job Searches').all().map(i => i.json);
const postings = [...s.postings];
const holds = [...s.holds];
const notes = [...s.ats_notes];
const seen = new Set(postings.map(p => canonUrl(p.url)));
const JOBISH = /(\/jobs?\/|\/careers?\/|\/positions?\/|\/vacanc|\/openings?\/|\/role|gh_jid=|lever\.co|ashbyhq|workable|myworkdayjobs|smartrecruiters|pinpointhq|bamboohr|teamtailor|recruitee|personio|zohorecruit|bayt\.com|gulftalent|naukrigulf|indeed\.|welcometothejungle|otta\.com)/i;
const parseRel = t => {
  const m = lc(t).match(/(\d+)\s+(minute|hour|day|week|month)s?\s+ago/);
  if (m) { const mult = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6 }[m[2]]; return CFG.started_ms - Number(m[1]) * mult; }
  const t2 = Date.parse(t); return Number.isFinite(t2) ? t2 : null;
};
const normTitle = t => lc(t).replace(/\(.*?\)|[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
let searches = 0;
$input.all().forEach((it, i) => {
  const q = queries[i] || {};
  const d = it.json || {};
  searches++;
  if (q.purpose === 'linkedin_job' || q.purpose === 'link_lookup') {
    const li = q.purpose === 'linkedin_job';
    const hit = (d.organic || []).find(o => lc(o.link || '').includes(lc(q.job_id)));
    if (!hit) { holds.push(holdRow(s.company, '', 'find roles', (li ? 'LinkedIn Job Link not found through Google (new, or not indexed yet).' : `Your Job Link ${q.why} and was not found through Google.`) + ' Paste the company\'s own job link, or it will be tried again later.' + (d.error ? ' (search error)' : ''), s.domain, q.link)); return; }
    const tt = clean(String(hit.title || '').replace(/\s*[|–-]\s*(LinkedIn|Indeed.*|Bayt.*|GulfTalent.*|Naukrigulf.*|Welcome to the Jungle.*)$/i, ''));
    const m = tt.match(/^(.*?)\s+hiring\s+(.*?)\s+in\s+(.*)$/i);
    const parts = tt.split(/\s+[|–-]\s+/);
    const title = clean(m ? m[2] : parts[0]);
    // location: LinkedIn's title says it; elsewhere the first of my market words found in the title or snippet
    const location = clean(m ? m[3] : (marketOfLocation(tt + ' ' + (hit.snippet || '')) ? tt + ' ' + (hit.snippet || '') : ''));
    const nt = normTitle(title);
    const match = postings.find(p => !p.pinned && !['search', 'discovery'].includes(p.ats) && nt.length > 5 && (normTitle(p.title) === nt || normTitle(p.title).includes(nt) || nt.includes(normTitle(p.title))));
    const site = li ? 'LinkedIn' : hostOf(q.link);
    if (match) { match.pinned = true; match.apply_url = match.url; match.url = q.link; match.found_via = `your Job Link (${site}), matched on ${match.ats}`; return; }
    const posted = hit.date ? parseRel(hit.date) : null;
    postings.push({ job_id: (li ? 'linkedin:' : 'link:') + q.job_id, ats: li ? 'linkedin' : 'link', title, url: q.link, apply_url: q.link, location, remote: /remote/i.test(location),
      posted_ms: posted, date_source: posted != null ? 'google.result_date (search index date)' : 'none', date_trusted: posted != null,
      description: clean(hit.snippet), snippet_only: true, named: postingContacts(hit.snippet, ''), source: site + ' via google', pinned: true, found_via: `your Job Link (${site}, Google snippet only)` });
    return;
  }
  // fallback search
  let listing = 0;
  if (d.error) notes.push('serper jobs search failed');
  (d.organic || []).forEach(o => {
    const gr = googleRedirect(o.link);   // 21 Nov 2026: a Google redirect gives its real link; an opaque one is not a posting
    if (gr === '') return;
    const link = String(gr || o.link || '');
    if (!JOBISH.test(link) || /linkedin\.com/i.test(link) || seen.has(canonUrl(link))) return;
    // a search or listing page ("Jobs at <company>", "<n> jobs", "Careers") is not one posting: ignored (score-v7)
    if (listingPage(o.title, link)) { listing++; return; }
    seen.add(canonUrl(link));
    const posted = o.date ? parseRel(o.date) : null;
    const title = clean(String(o.title || '').split(/\s[|–-]\s/)[0]);
    postings.push({ job_id: 'url:' + canonUrl(link), ats: 'search', title, url: link,
      location: clean(o.snippet), remote: false,
      posted_ms: posted, date_source: posted != null ? 'google.result_date (search index date)' : 'none',
      date_trusted: posted != null && CFG.trust_search_result_dates,
      description: clean((o.title || '') + '. ' + (o.snippet || '')), snippet_only: true, named: postingContacts(o.snippet, ''), source: 'serper search' });
  });
  if (listing) notes.push(`search: ${listing} listing or search pages ignored`);
});
return [{ json: { ...s, postings, holds, ats_notes: notes, stats: { ...s.stats, serper_searches: s.stats.serper_searches + searches } } }];
