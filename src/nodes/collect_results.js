// COLLECT RESULTS (reused from the Partner agent): merge LinkedIn results, dedupe, number them,
// and keep a map of every profile URL that really appeared (the URL-must-appear check uses it).
// A deterministic pre-screen marks results that mention the company and the market.
// People you named, or the posting named, only have to look current; a name read from the posting
// must also match the result and show this company.
//@helpers
const builds = $('__BUILD_NODE__').all().map(i => i.json);
const s = builds[0];
const candidates = [...(s.candidates || [])];
const links = { ...(s.links || {}) };
const seen = new Set(Object.keys(links));
const markets = s.contact_markets || [s.contact_market];
const coWords = lc(s.linkedin_name).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['the', 'and', 'inc', 'ltd', 'llc', 'group', 'company'].includes(w));
const FORMER = /\b(ex|former|formerly|previously|past)[\s-]/i;
const holds = [...(s.holds || [])];
const runs = [...(s.searches_run || [])];
let plausible = 0, errors = 0;
$input.all().forEach((it, i) => {
  const search = (builds[i] || s).search;
  const d = it.json || {};
  if (d.error) errors++;
  let found = 0;
  (d.organic || []).forEach(o => {
    const link = String(o.link || '').split('?')[0];
    const h = handleOf(link);
    if (!h || seen.has(h)) return;
    seen.add(h);
    links[h] = 'https://www.linkedin.com/in/' + h;
    const text = (o.title || '') + ' ' + (o.subtitle || '') + ' ' + (o.snippet || '');   // score-v16: the subtitle holds location and current company
    const mentionsCompany = coWords.length ? coWords.every(w => hasWord(text, w)) : false;
    const markets_hit = markets.filter(m => m === 'Remote' || ((CFG.markets[m] || {}).aliases || []).some(a => hasWord(text, a)));
    // score-v16: a subtitle showing another company as the current one ("London · Chief People Officer · Autobay") counts as former
    const elsewhere = String(o.subtitle || '').split('·').map(clean).filter(Boolean).length >= 2 && coWords.length > 0 && !worksAtNow(o, coWords.join(' '));
    const former = FORMER.test(text) || elsewhere;
    const nameHit = (search.names || []).find(n => lc(n).split(/\s+/).every(w => lc(o.title || '').includes(w)));
    const named = nameHit ? (s.posting_names || []).find(x => x.name === nameHit) : null;
    const provided_by = (search.mine || []).includes(h) ? 'you' : ((search.from_posting || []).includes(h) || named) ? 'posting' : '';
    const ok = provided_by === 'you' || (provided_by === 'posting' && !named) ? !former
      : named ? (mentionsCompany && !former)
      : (mentionsCompany && markets_hit.length > 0 && !former);
    if (ok) { plausible++; found++; }
    candidates.push({ n: candidates.length + 1, title: clean(o.title), snippet: clean([o.subtitle, o.snippet].filter(Boolean).join(' · ')), link: links[h], handle: h,
      rungs: provided_by === 'you' ? 'hiring_team' : provided_by === 'posting' ? 'named_in_posting' : search.rungs.join('/'),
      provided: !!provided_by, provided_by, named_job: named ? named.job_id : '', prescreen: ok, markets_hit,
      prescreen_note: former ? 'looks former' : provided_by === 'you' ? "your Contact's LinkedIn" : provided_by === 'posting' ? (mentionsCompany ? 'named in the posting' : 'named in the posting (company not in snippet)')
        : !mentionsCompany ? 'company not named' : !markets_hit.length ? 'market not stated' : 'ok' });
  });
  for (const h of (search.mine || [])) if (!(d.organic || []).some(o => handleOf(o.link) === h))
    holds.push(holdRow(s.company, '', 'contact search', `The person in Contact's LinkedIn (linkedin.com/in/${h}) was not found through Google, so it could not be checked; other contacts were searched instead.`, s.domain, ''));
  runs.push({ group: search.group, rungs: search.rungs, results: (d.organic || []).length, plausible: found, error: d.error ? String(d.error.message || d.error).slice(0, 120) : '' });
});
// a LinkedIn "job poster" Google has not indexed: LinkedIn's own job page is the evidence
if (s.search.group < 0) for (const ps of (s.posting_posters || [])) {
  if (seen.has(ps.handle)) continue;
  seen.add(ps.handle);
  links[ps.handle] = 'https://www.linkedin.com/in/' + ps.handle;
  const coWords2 = coWords.length ? coWords : [];
  const ok = !FORMER.test(ps.headline) && (!ps.headline || !coWords2.length || coWords2.every(w => hasWord(ps.headline, w)) || /recruit|talent|\bhr\b|hiring/i.test(ps.headline));
  if (ok) plausible++;
  candidates.push({ n: candidates.length + 1, title: `${ps.name} - ${ps.headline}`, snippet: 'Shown as the job poster on the LinkedIn job page.', link: links[ps.handle], handle: ps.handle,
    rungs: 'named_in_posting', provided: true, provided_by: 'posting', named_job: ps.job_id, prescreen: ok, markets_hit: [], prescreen_note: ok ? 'job poster on LinkedIn' : 'job poster headline does not match' });
}
const group = s.search.group;
const nextGroup = group + 1;
const need_next = plausible === 0 && (errors === 0 || group < 0) && nextGroup < CFG.ladder_search_groups.length;
const { search, ...rest } = s;
return [{ json: { ...rest, holds, candidates: candidates.slice(0, CFG.caps.max_search_results), links, searches_run: runs,
  need_next, stats: { ...s.stats, serper_searches: s.stats.serper_searches + $input.all().length } } }];
