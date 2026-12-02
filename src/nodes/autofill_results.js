// AUTO-FILL, step 2: read the search results.
//  - Domain: the first result on a site named after the company (not a job board, directory or social site).
//  - Careers Page: a public job board link (kept only if its postings name the company, checked in Parse Jobs),
//    otherwise a careers or jobs page on the company's own site.
// What is confirmed is used in this run and written to Target Companies; the rest goes to Holds (Build Run Output).
//@helpers
const c = { ...$('Auto-fill Check').first().json };
if (!c.autofill_q) return [{ json: c }];
const d = $input.first().json || {};
const org = Array.isArray(d.organic) ? d.organic : [];
const af = { ...c.autofill, tried: true, domain: '', careers: '', board: '', why: [] };
const compact = s => lc(s).replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const name = compact(c.company);
// the name without endings such as Co, Ltd or Group ("Cove Co" -> cove.com)
const core = compact(lc(c.company).replace(/\b(co|company|inc|ltd|limited|llc|plc|gmbh|group|holdings?|technologies|technology|tech|labs|hq|fz-?llc|fze)\b\.?/g, ' '));
const NOT_OWN = /(linkedin|glassdoor|indeed|bayt|gulftalent|naukri|wikipedia|crunchbase|facebook|instagram|twitter|x\.com|youtube|tiktok|zoominfo|bloomberg|pitchbook|tracxn|craft\.co|dnb\.com|apollo\.io|rocketreach|wellfound|builtin|levels\.fyi|ambitionbox|comparably|owler|google|apple\.com|play\.google|medium\.com|reddit)/i;
const PREFIX = /^(www|careers|career|jobs|job|apply|join|work|en|ar)\./;
const siteOf = h => { let x = lc(h); while (PREFIX.test(x)) x = x.replace(PREFIX, ''); return x; };
const named = h => { const label = compact(siteOf(h).split('.')[0]); return !!label && !!name && (label === name || (core.length >= 3 && label === core) || (name.length >= 4 && label.startsWith(name)) || (label.length >= 5 && name.startsWith(label))); };
if (d.error || !org.length) af.why.push(d.error ? 'the search failed' : 'the search found nothing');
for (const o of org) {
  const link = String(o.link || ''), h = hostOf(link);
  if (!h) continue;
  const b = boardOf(link);
  if (b && !af.board) { af.board = b[0] === 'pinpoint' ? `https://${b[1]}.pinpointhq.com` : link.replace(/[?#].*$/, ''); continue; }
  if (NOT_OWN.test(h) || ATS_OR_SOCIAL.test(h) || !named(h)) continue;
  if (!af.domain) af.domain = siteOf(h);
  const own = siteOf(h) === af.domain;
  if (own && !af.careers && (/^(careers?|jobs?|join|work)\./i.test(h) || /\/(careers?|jobs|join-us|join|work-with-us|vacancies|open-positions)(\/|$|\?|#)/i.test(link)))
    af.careers = link.replace(/[?#].*$/, '');
}
if (af.need_domain && !af.domain && org.length) af.why.push('no result on a site named after the company');
// this run uses what was found: the board is read (and kept only if its postings name the company)
if (af.need_domain && af.domain) c.domain = af.domain;
if (af.need_careers && af.board) { c.careers_page = af.board; c.autofill_board = af.board; }
if (af.need_careers && !af.board && !af.careers && org.length) af.why.push('no job board or careers page found for it');
return [{ json: { ...c, autofill: af } }];
