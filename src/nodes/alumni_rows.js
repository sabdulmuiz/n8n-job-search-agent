// Alumni (C3), step 2: read each search's results. A person counts only when the result names one of the role's schools
// (alumniSchools; a `not` name such as another university never counts) AND the
// company, and shows them in the role's market (Remote and Other are not checked). The first such person (not already in
// Outreach) gets an Outreach row, Type Alumni, with a note from Config alumni.template. Every search gets one Holds row
// (stage "alumni"); one that found no one carries your university's alumni page in Job Link for the LinkedIn Queue.
//@helpers
const AL = CFG.alumni || {};
const searches = $('Alumni Searches').all().map(i => i.json);
let results = [];
try { results = $('Serper Alumni').all().map(i => i.json || {}); } catch (e) {}
const known = new Set(readRows('Read Outreach').map(r => handleOf(cellOf(r, 'LinkedIn Profile'))).filter(Boolean));
const hasCompany = (t, c) => { const n = normName(c); return !!n && normName(t).includes(n); };
const outreach = [], holds = [];
const max = CFG.limits.linkedin_note_max_chars - CFG.sender_first_name.length - 1;
searches.forEach((a, i) => {
  const organic = ((results[i] || {}).organic || []).filter(o => /linkedin\.com\/in\//i.test(o.link || ''));
  const mk = ['Remote', 'Other'].includes(a.market) ? null : (CFG.markets[a.market] || { aliases: [] });
  const schools = alumniSchools(a.market), why = [];
  let pick = null;
  for (const o of organic) {
    const text = `${o.title || ''} ${o.subtitle || ''} ${o.snippet || ''}`, name = clean(String(o.title || '').split(/\s[-–|]\s/)[0]);
    const sc = schoolIn(text, schools);
    if (!sc || !hasCompany(text, a.company)) continue;
    if (!worksAtNow(o, a.company)) { why.push(`${name} is not shown working at ${a.company} now`); continue; }   // score-v16
    if (known.has(handleOf(o.link))) { why.push(`${name} is already in Outreach`); continue; }
    if (mk && !(mk.aliases || []).some(x => hasWord(lc(text), x))) { why.push(`${name} is not shown in ${a.market}`); continue; }
    // score-v16: the role is the title's middle part ("Name - Role - Company"); "Name - Company" has none, so it stays blank
    const parts = String(o.title || '').replace(/\s*[|\-–]\s*linkedin\s*$/i, '').split(/\s+[-–|]\s+/);
    let role = parts.length >= 3 ? parts[1] : parts.length === 2 && /\s(at|@)\s/i.test(parts[1]) ? parts[1] : '';
    role = clean(role.replace(new RegExp('\\s(at|@)\\s.*$', 'i'), ''));
    if (role && hasCompany(role, a.company) && companyWords(role).length <= companyWords(a.company).length) role = '';
    pick = { name, role, link: o.link, text, school: sc.name };
    break;
  }
  const pageOf = s => s.alumni_page ? s.alumni_page + (s.alumni_page.includes('?') ? '&' : '?') + 'keywords=' + encodeURIComponent(a.company) : '';
  const pages = schools.map(s => ({ name: s.name, url: pageOf(s) })), page = (pages.find(p => p.url) || {}).url || '';
  if (!pick) {
    const more = pages.filter(p => p.url !== page).map(p => p.url ? `${p.name}: ${p.url}` : `${p.name}: search LinkedIn yourself`);
    holds.push(holdRow(a.company, a.role, 'alumni', `No alumni found by Google search (${schools.map(s => s.name).join(', ')})${why.length ? ' (' + why.join('; ') + ')' : ''}. Find alumni yourself on LinkedIn (link in Job Link${more.length ? '; ' + more.join('; ') : ''}), then add them to Outreach.`, '', page));
    return;
  }
  const first = pick.name.split(' ')[0];
  const fill = t => clean(String(t || '').replace('[Name]', first).replace('[School]', pick.school).replace('[Role]', a.role).replace('[Company]', a.company).replace('[Proof]', proofFor(a.track)));
  let note = fill(AL.template);
  if (note.length > max) note = fill(AL.template_short || AL.template);
  if (note.length > max) note = note.slice(0, max).replace(/\s+\S*$/, '');
  outreach.push({ 'Name': pick.name, 'Company': a.company, 'Their Role': pick.role, 'Type': 'Alumni', 'Market': a.market, 'Channel': 'LinkedIn',
    'Date Sent': '', 'Replied?': '', 'Reply Date': '', 'Follow-up Due': $('Build Run Output').first().json.out_follow || '', 'Linked Pipeline ID': a.pipeline_id, 'Outcome': '',
    'Notes': `Alumni contact for the ${a.role} role (Google shows ${pick.school} and ${a.company}). Check their profile, then send the note yourself.`,
    'LinkedIn Profile': clean(pick.link), 'Email': '', 'Email Status': '', 'Phone': '', 'Phone Source': '',
    'Contact Check': `Google result names ${pick.school} and ${a.company}${mk ? ' and shows ' + a.market : ''}`, 'Contact Source': 'Google search (alumni)',
    'Ask Variant': '', 'LinkedIn Note (draft)': note + '\n' + CFG.sender_first_name, 'Email / InMail (draft)': '', 'Follow-up Sent': '', 'Run ID': CFG.run_id, 'Follow-up (draft)': '' });
  holds.push(holdRow(a.company, a.role, 'alumni', `Alumni contact found: ${pick.name} (Outreach, Type Alumni).`, '', ''));
});
return [{ json: { outreach, holds } }];
