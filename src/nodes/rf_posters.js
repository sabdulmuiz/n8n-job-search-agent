// ROLE-FIRST CONTACTS, step 1 (score-v22): before scoring, the only people offered to the model are the roles' LinkedIn job
// posters (from LinkedIn's page or Apify; no Google search, no cost). A poster counts only when their headline does not show a
// former job and either names this company or reads as a recruiter or hiring role (the usual check for posters). Tier A roles
// left without a contact get one Google search after scoring (RF Contact Search); Tier B roles get none.
//@helpers
const s = $input.first().json;
const candidates = [], links = {};
const coWords = lc(s.linkedin_name || s.company).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['the', 'and', 'inc', 'ltd', 'llc', 'group', 'company'].includes(w));
const FORMER = /\b(ex|former|formerly|previously|past)[\s-]/i;
let plausible = 0;
for (const ps of s.posting_posters || []) {
  if (!ps.handle || links[ps.handle]) continue;
  links[ps.handle] = 'https://www.linkedin.com/in/' + ps.handle;
  const head = clean(ps.headline || '');
  // another company named as the current one ("Recruiter at Other Co") is not this company's poster
  const atOther = /\b(at|@)\s+([A-Z][\w&.\- ]{2,40})/.exec(head);
  const otherCo = atOther && coWords.length && !coWords.every(w => hasWord(lc(atOther[2]), w));
  const ok = !FORMER.test(head) && !otherCo && (!head || !coWords.length || coWords.every(w => hasWord(head, w)) || /recruit|talent|\bhr\b|hiring|people/i.test(head));
  if (ok) plausible++;
  candidates.push({ n: candidates.length + 1, title: `${ps.name} - ${head}`, snippet: 'Shown as the job poster on the LinkedIn job page.', link: links[ps.handle], handle: ps.handle,
    rungs: 'named_in_posting', provided: true, provided_by: 'posting', named_job: ps.job_id, prescreen: ok, markets_hit: [],
    prescreen_note: ok ? 'job poster on LinkedIn' : otherCo ? 'job poster headline names another company' : 'job poster headline does not match' });
}
return [{ json: { ...s, candidates, links, searches_run: [{ group: -1, rungs: ['job poster'], results: candidates.length, plausible, error: '' }], need_next: false } }];
