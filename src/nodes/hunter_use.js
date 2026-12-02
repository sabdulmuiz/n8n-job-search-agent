// HUNTER FALLBACK, step 4: a person from Hunter is used only if Google shows their LinkedIn profile with
// this company as their current employer (score-v16: worksAtNow; not as a former employee), like every other contact. One contact per role.
// B1 (14 Nov): the Google result must also show the role's market (a Remote or Other role is not checked). A person
// shown elsewhere is skipped and the next one tried; if none is left, the role keeps no contact and Notes say why.
//@helpers
const people = $('Hunter People').all().map(i => i.json);
const FORMER = /\b(ex|former|formerly|previously|past)[\s-]/i;
const extra = [], resolved = [], refused = {};
let credits = people.reduce((a, p) => a + (p.returned || 0), 0);
$input.all().forEach((it, i) => {
  const p = people[i]; if (!p || p.skip) return;
  const j = p.job;
  if (resolved.includes(j.job_link)) return;
  const coWords = lc(j.linkedin_name || j.company).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['the', 'and', 'inc', 'ltd', 'llc', 'group', 'company'].includes(w));
  const jm = j.contact_market || j.market;
  const mk = !jm || ['Remote', 'Other'].includes(jm) ? null : (CFG.markets[jm] || { aliases: [] });
  const inMarket = o => !mk || (mk.aliases || []).some(a => hasWord((o.title || '') + ' ' + (o.subtitle || '') + ' ' + (o.snippet || ''), a));   // score-v16: the subtitle holds the location
  const named = ((it.json || {}).organic || []).filter(o => {
    const text = (o.title || '') + ' ' + (o.snippet || '');
    const nameOk = lc(p.person.name).split(/\s+/).every(w => lc(o.title || '').includes(w));
    const handleOk = !p.person.handle || handleOf(o.link) === lc(p.person.handle);
    return handleOf(o.link) && nameOk && handleOk && coWords.every(w => hasWord(text, w)) && !FORMER.test(text);
  });
  // score-v16: the company must be their current employer as the result shows it (worksAtNow), not just named on the page
  const hit = named.find(o => worksAtNow(o, j.linkedin_name || j.company));
  if (!hit) {
    if (named.length) (refused[j.job_link] = refused[j.job_link] || []).push(`${p.person.name} (Hunter) is not shown working at ${j.company} now (LinkedIn: ${currentEmployers(named[0]).join(', ') || 'no current employer shown'})`);
    return;
  }
  if (!inMarket(hit)) { (refused[j.job_link] = refused[j.job_link] || []).push(`${p.person.name} (Hunter) is not shown in ${jm}`); return; }
  const v = p.person.verification || {};
  extra.push({ ...j, contact_name: p.person.name, first_name: p.person.first, last_name: p.person.last,
    contact_role: p.person.position || clean(String(hit.title || '').split(' - ')[1] || ''), contact_rung: 'Hunter domain search (' + (p.person.department || 'department not given') + ')',
    linkedin_url: 'https://www.linkedin.com/in/' + handleOf(hit.link), linkedin_handle: handleOf(hit.link), match_reason: 'Hunter lists them at the company; Google shows their LinkedIn with the company',
    prefilled: true, email: p.person.email, email_status: v.status || (p.person.email ? 'unknown' : 'not found'), email_verified_at: v.date || '',
    contact_check: p.person.email ? 'Verified: Hunter lists this person at the company and LinkedIn shows the company' : 'No email found',
    phone: p.person.phone, phone_source: p.person.phone ? 'Hunter Domain Search' : '', hunter_credits: 0 });
  resolved.push(j.job_link);
});
for (const l of resolved) delete refused[l];
return [{ json: { extra, resolved, refused, credits, searches: $('Need Domain Search?').all().length } }];
