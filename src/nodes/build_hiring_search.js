// CONTACT SEARCH, step 0: people you named (Contact's LinkedIn) and people named in the posting itself
// (a linkedin.com/in link, or "Your recruiter: Jane Doe"). Google (via Serper) is asked for exactly those
// people, so each is checked like any other contact: the URL must appear in the results, a result that
// shows a former employee is not used, and a name found in the text must also show this company.
//@helpers
const s = $input.first().json;
const mine = (s.hiring_contacts || []).map(handleOf).filter(Boolean);
const fromPosting = (s.posting_handles || []).filter(h => !mine.includes(h));
const handles = [...mine, ...fromPosting].slice(0, 4);
const names = (s.posting_names || []).map(x => x.name).slice(0, 3);
const gl = (CFG.markets[(s.contact_markets || [s.contact_market])[0]] || {}).gl || 'us';
const out = [];
if (handles.length) out.push({ group: -1, rungs: ['hiring_team'], provided: handles, mine, from_posting: fromPosting, names: [], q: handles.map(h => `site:linkedin.com/in/${h}`).join(' OR '), gl, num: 10 });
if (names.length) out.push({ group: -1, rungs: ['named_in_posting'], provided: [], mine: [], from_posting: [], names, q: `site:linkedin.com/in (${names.map(n => `"${n}"`).join(' OR ')}) "${s.linkedin_name}"`, gl, num: 10 });
return out.map(search => ({ json: { ...s, search } }));
