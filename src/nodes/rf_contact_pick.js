// ROLE-FIRST CONTACTS, step 3 (score-v22): code picks a contact for each Tier A role still without one from the search's
// LinkedIn results (no second model call). A person counts only when the result names this company, shows them working there
// now (the subtitle's current employer), is not marked former, is shown in the role's market (Remote and Other are not
// checked) and passes the team and region checks (contactTeamWhy, contactRegionWhy). Someone in the role's own function
// (contact_functions) comes first. A role with nobody keeps the reason in Notes; it may still get the Hunter fallback.
// score-v23 (recruiter_fallback): when no one in the team qualifies, a recruiter or talent partner at the company now, shown in
// the role's market (and its region), is the contact instead.
//@helpers
const B = $('RF Contact Search Build').first().json || {};
const s = B;   // the company's state (the Serper node's output is only the search reply)
const searched = !!B.rf_search;
let res = {};
if (searched) { try { res = $('Serper RF Contact Search').first().json || {}; } catch (e) { res = {}; } }
const roles_out = (s.roles_out || []).map(r => ({ ...r }));
const candidates_out = [...(s.candidates_out || [])];
let contact_needed = [...(s.contact_needed || [])];
const stats = { ...(s.stats || {}), serper_searches: ((s.stats || {}).serper_searches || 0) + (searched ? 1 : 0) };
let contactFound = s.contact_found || 0;
const coWords = lc(s.linkedin_name || s.company).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['the', 'and', 'inc', 'ltd', 'llc', 'group', 'company'].includes(w));
const FORMER = /\b(ex|former|formerly|previously|past)[\s-]/i;
const RECRUITER = CONTACT_HR;   // C3: recruiters, talent and HR (an "HCM Specialist" is a recruiter-type contact)
const recruiterOk = !!(((CFG.sources || {}).role_first) || {}).recruiter_fallback;
// a LinkedIn name without direction marks, a second name in quotes or brackets, or other scripts (a name followed by the same name in Arabic, in quotes)
const personName = t => clean(String(t || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\u201c"\u00ab(\[][^\u201d"\u00bb)\]]*[\u201d"\u00bb)\]]/g, ' ')
  .replace(/[^\p{Script=Latin}\s.'-]/gu, ' '));
const results = (res.organic || []).map(o => {
  const handle = handleOf(String(o.link || '').split('?')[0]);
  const text = [o.title, o.subtitle, o.snippet].filter(Boolean).join(' ');
  const parts = clean(o.title || '').replace(/\s*\|\s*LinkedIn.*$/i, '').split(/\s+[-–|]\s+/);
  return { o, handle, text, name: personName(parts[0] || ''), role: clean(parts[1] || ''), head: [o.title, String(o.subtitle || '').split('·')[0]].join(' | ') };
}).filter(x => x.handle && x.name.split(/\s+/).length >= 2);
for (const r of roles_out) {
  if (r.tier !== 'A' || r.contact_name) continue;
  if (!searched) { r.contact_why = `No contact: no usable job poster, and ${B.rf_skip || 'no search was made'}.`; continue; }
  const p = (s.postings || []).find(x => x.url === r.job_link) || {};
  const fnWords = (CFG.contact_functions || {})[r.track] || [];
  const ok = results.map(x => {
    let w = '';
    if (!coWords.length || !coWords.every(c => hasWord(x.text, c))) w = 'company not named';
    else if (FORMER.test(x.text) || (String(x.o.subtitle || '').split('·').filter(Boolean).length >= 2 && !worksAtNow(x.o, coWords.join(' ')))) w = 'not shown working there now';
    else if (!['Remote', 'Other'].includes(r.market) && !((CFG.markets[r.market] || {}).aliases || []).some(a => hasWord(x.text, a))) w = `not shown in ${r.market}`;
    else if (contactRetail(x.head)) w = `a "${contactRetail(x.head)}" title is not a hiring contact`;
    else if (contactNoTitle(x.role)) w = 'no job title shown (a LinkedIn tagline only)';   // 19 Nov 2026 (Metaview)
    else if (RECRUITER.test(x.role || x.head)) w = !recruiterOk ? 'a recruiter' : contactRegionWhy(x.head, r.market, p.job_region, `${r.role} ${p.location || ''}`) || '';
    else w = contactTeamWhy(x.head, r.role, r.track) || contactRegionWhy(x.head, r.market, p.job_region, `${r.role} ${p.location || ''}`) || '';
    return { ...x, w, fn: fnWords.some(k => hasWord(x.role || x.head, k)) ? 1 : 0, rec: RECRUITER.test(x.role || x.head) ? 1 : 0 };
  });
  const best = ok.filter(x => !x.w).sort((a, b) => a.rec - b.rec || b.fn - a.fn)[0];
  if (!best) {
    const reasons = [...new Set(ok.map(x => x.w))].slice(0, 3).join('; ');
    r.contact_why = `No contact: no usable job poster; one Google search found ${results.length} profiles, none qualified${reasons ? ` (${reasons})` : ''}.`;
    continue;
  }
  const nameParts = best.name.split(' ');
  Object.assign(r, { contact_name: best.name, first_name: nameParts[0], last_name: nameParts.slice(1).join(' '), contact_role: best.role, contact_rung: best.rec ? 'recruiter (role-first fallback, picked by code)' : 'role-first search (picked by code)',
    linkedin_url: 'https://www.linkedin.com/in/' + best.handle, linkedin_handle: best.handle, match_reason: `Google result names ${s.company}${best.rec ? `; a recruiter: no one in the role's team qualified` : best.fn ? ', in the role\'s function' : ''}.` });
  delete r.contact_why;
  candidates_out.push(r); contactFound++;
  contact_needed = contact_needed.filter(x => x.job_link !== r.job_link);
}
return [{ json: { ...s, roles_out, candidates_out, contact_needed, contact_found: contactFound, stats } }];
