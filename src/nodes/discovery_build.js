// DISCOVERY, step 1: one Google search (via Serper) per market and board group, using your alert keywords.
// Only Google's index is searched. Group 'ATS' is the public job boards the agent reads (Config ats_sites):
// a role found there is read again from the board, and the board's own date decides freshness.
//@helpers
const D = CFG.discovery || {};
if (!D.enabled || lightRun() || backlogRun()) return [{ json: { q: '' } }];   // 27 Nov 2026 pm: no discovery in a light run; 2 Dec: nor in the evening backlog run
const FOCUS = runFocus();   // 2 Dec 2026 (Part B): a focused run searches that market only
const out = [];
// score-v23: weekly groups run on weekly_day only; a search's `daily` groups run every day
const weeklyToday = D.weekly_day == null || new Date(CFG.today + 'T12:00:00Z').getUTCDay() === Number(D.weekly_day);
for (const sc of D.searches || []) {
  if (sc.start_date && CFG.today < sc.start_date) continue;
  if (FOCUS && sc.market !== FOCUS && !(sc.markets || []).includes(FOCUS)) continue;
  const loc = sc.location ? ` (${sc.location})` : '';
  const words = q => q.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean).length, max = D.max_query_words || 32;
  for (const [gi, g] of (sc.boards || []).entries()) {
    if (!weeklyToday && !(sc.daily || []).includes(gi)) continue;
    const group = g === 'ATS' ? (D.ats_sites || []) : g;
    if (!group.length) continue;
    const sites = '(' + group.map(b => `site:${b}`).join(' OR ') + ')';
    // score-v17: titles cut in cut_order (Data Analyst, then Strategy, then Business Analyst) until the query fits
    let kws = [...sc.keywords];
    const build = () => `${sites} (${kws.map(k => `"${k.replace(/"/g, '')}"`).join(' OR ')})${loc}`;
    for (const c of D.cut_order || []) {
      while (words(build()) > max) { const i = kws.findIndex(k => lc(k).startsWith(lc(c))); if (i < 0) break; kws.splice(i, 1); }
    }
    // tilt towards tech companies (score-v7): as many tilt words as fit in Google's 32-word limit, as one OR group
    const tiltWords = D.tech_tilt_words || [];
    let q = build();
    for (let n = tiltWords.length; n > 0; n--) {
      const t = `${q} (${tiltWords.slice(0, n).join(' OR ')})`;
      if (words(t) <= max) { q = t; break; }
    }
    out.push({ json: { q, gl: (CFG.markets[sc.market] || {}).gl || 'us', num: D.results_per_search || 10, tbs: D.recency || 'qdr:w',
      market: sc.market, boards: group, keywords: kws } });
  }
}
return out.length ? out : [{ json: { q: '' } }];
