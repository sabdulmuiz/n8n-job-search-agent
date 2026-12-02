// DISCOVERY, step 4: keep a result only if code finds the model's title and company in the result text.
// Kept roles go to Intake, which merges them into your Target Companies (same company) or brings the company in (and adds it to Target Companies).
//@helpers
const s = $input.first().json;
const stats = { discovery_searches: s.searches || 0, discovery_results: s.results.length, discovery_kept: 0, discovery_rejected: 0, llm_calls: s.llm_attempts || 1, llm_fallbacks: s.llm_fallback_count || 0 };
if (!s.llm_ok) return [{ json: { discovered: [], stats: { ...stats, discovery_error: 'parse failed (' + (s.llm_log || []).join('; ') + ')' } } }];
let m; try { const txt = String((((s.llm_response.choices || [])[0] || {}).message || {}).content || ''); m = JSON.parse((txt.match(/\{[\s\S]*\}/) || [txt])[0]); } catch (e) { m = { postings: [] }; }
const byN = new Map(s.results.map(r => [r.n, r]));
const norm = t => lc(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const parseRel = t => {
  const x = lc(t).match(/(\d+)\s+(minute|hour|day|week|month)s?\s+ago/);
  if (x) { const mult = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6 }[x[2]]; return CFG.started_ms - Number(x[1]) * mult; }
  const t2 = Date.parse(t); return Number.isFinite(t2) ? t2 : null;
};
const discovered = [];
const holds = [];
// score-v10: code decides what is one posting (a board link with a job ID, or Config discovery.posting_link_patterns);
// the model's is_job_posting counts only for other links. The company must appear in the result text or fit the board's
// name in the link; on a board link that names someone else (a place, a job site), the board's name is used instead and
// the board's own company name replaces it once the board is read. A job site's placeholder for a hidden employer is held.
const D = CFG.discovery || {};
const postingRx = (D.posting_link_patterns || []).map(x => new RegExp(x, 'i'));
const placeholder = n => (D.placeholder_companies || []).some(x => normName(n) === normName(x) || lc(n).startsWith(lc(x) + ' '));
// a location in the snippet that is only a phone-code list ("Saudi Arabia (+966). Senegal (+221)") is not the job's location
const noPhoneCodes = t => String(t || '').replace(/[A-Z][\p{L} .'&-]{1,40}\s*\(\+\d{1,4}\)[.,;]?/gu, ' ');
// score-v11: some job sites put the company and the place in the posting's own link ("...-jobs-in-doha-qatar-in-example-technology-
// 2-to-5-years-n-cd-...-jid-..."). The link describes this one posting; a search snippet can mix several, so the link wins.
const linkFacts = u => {
  const m = String(u || '').match(/naukrigulf\.com\/.*?-jobs-in-([a-z-]+?)-in-([a-z0-9-]+?)-\d+-to-\d+-years/i);
  if (!m) return null;
  const words = x => x.split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  return { location: words(m[1]), company: words(m[2]) };
};
const byPostingKey = new Set();
const aggregators = [];   // score-v23: job aggregators are not employers
for (const p of (Array.isArray(m.postings) ? m.postings : [])) {
  const r = byN.get(Number(p.n));
  if (!r) continue;
  const bid = boardPostingId(r.link), board = boardOf(r.link);
  const codeSays = !!bid || postingRx.some(x => x.test(r.link));
  if (!codeSays && p.is_job_posting !== true) continue;
  const text = norm(r.title + ' ' + r.snippet);
  let company = clean(p.company), from = 'result';
  const title = clean(p.title), location = clean(p.location);
  const titleWords = norm(title).split(' ').filter(w => w.length > 2);
  const titleOk = titleWords.length && titleWords.filter(w => text.includes(w)).length >= Math.ceil(titleWords.length * 0.6);
  if (board && (!company || !nameFitsSlug(company, board[1]))) { company = nameFromText(board[1], r.title, title, r.snippet) || prettySlug(board[1]); from = 'board'; }
  const lf = linkFacts(r.link);
  if (lf && (!company || !nameFitsSlug(company, lf.company.replace(/\s+/g, '-')))) { company = lf.company; from = 'link'; }
  const companyOk = company && (from === 'board' || from === 'link' || text.includes(norm(company)));
  if (!companyOk || !titleOk) { stats.discovery_rejected++; continue; }
  if (isAggregator(company) || isAggregator(p.company)) { stats.discovery_rejected++; aggregators.push(`${company} (${title})`); continue; }
  if (placeholder(company)) {
    stats.discovery_rejected++;
    holds.push(holdRow('(discovery)', title, 'intake', `Not added: "${company}" is the job site's name for a hidden employer. Open it yourself if it looks right.`, '', r.link));
    continue;
  }
  const key = bid ? bid.join(':') : canonUrl(r.link);
  if (byPostingKey.has(key)) continue;
  byPostingKey.add(key);
  // the market comes from the posting (title, location, snippet), never from the search that found it
  // score-v11: the place is read from a location (the link's, then the result's); the title and snippet can only name one of
  // your markets or say remote, never make up a place ("GTM Engineer As only")
  const where = lf ? lf.location : location && text.includes(norm(location)) ? location : '';
  let mi = where ? marketInfo(where, false) : { market: '', note: '' };
  // score-v23: a posting that shows its own location outside your markets is Other (never the search's market or a word in the snippet)
  if (!mi.market && where) mi = { market: 'Other', note: `Location ${where}: outside your markets.` };
  if (!mi.market && !where) mi = marketInfo([title, noPhoneCodes(r.snippet)].join(' ; '), false, { guessPlace: false });
  discovered.push({ company, company_from: from, model_company: clean(p.company), title, location: where, link: cleanLink(r.link), snippet: r.snippet,
    date_ms: r.date ? parseRel(r.date) : null, market: mi.market, market_note: mi.note, auth_check: mi.auth_check || '', search_market: r.market, board: r.board });
}
stats.discovery_kept = discovered.length;
if (aggregators.length) { stats.dropped_aggregator = aggregators.length; holds.push(holdRow('(discovery)', '', 'intake', `Not added: job aggregators, not employers (discovery.aggregators): ${aggregators.slice(0, 10).join('; ')}.`, '')); }
stats.dropped = s.dropped || {};
return [{ json: { discovered, holds, stats } }];
