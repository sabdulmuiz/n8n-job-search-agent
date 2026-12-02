// DETAILS, step 2: put the fetched descriptions (and dates, locations, named people) into the postings.
//@helpers
const reqs = $('Build Detail Requests').all().map(i => i.json);
const state = reqs[0].state;
if (reqs[0].idx === -1) return [{ json: state }];   // nothing to fetch
const postings = state.postings.map(p => ({ ...p }));
const ms = v => { if (v == null || v === '') return null; const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? t : null; };
// a bot-check page (Cloudflare and similar): the posting is held for you to open, never worked around
// the company name as a LinkedIn job page shows it (for an empty Company LinkedIn Name), when it is this company
const compact = t => normName(t).replace(/ /g, '');
const sameCo = n => { const a = compact(n), b = compact(state.company); return !!a && !!b && (a.includes(b) || b.includes(a)); };
const liNames = [];
const botCheck = t => /<title>[^<]*(just a moment|attention required|access denied|are you a robot|captcha)/i.test(t) || /cf-chl|challenge-platform|_cf_chl_opt/i.test(t);
$input.all().forEach((it, k) => {
  const r = reqs[k] || {};
  if (r.idx == null || r.idx < 0 || !postings[r.idx]) return;
  const p = postings[r.idx];
  const raw = it.json && !it.json.error ? it.json.data : null;
  if (raw == null) {
    p.detail_note = 'details could not be read';
    if (r.kind !== 'linkedin' && it.json && it.json.error && botCheck(JSON.stringify(it.json.error).slice(0, 20000))) p.bot_check = true;
    return;
  }
  if (r.kind === 'smartrecruiters') {
    let d; try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
    const sec = ((d.jobAd || {}).sections) || {};
    const html = ['companyDescription', 'jobDescription', 'qualifications', 'additionalInformation'].map(k2 => (sec[k2] || {}).text || '').join(' ');
    p.description = stripHtml(html).slice(0, 6000);
    p.named = postingContacts(p.description, html);
    p.snippet_only = false;
    return;
  }
  const html = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (r.kind === 'linkedin') {
    const li = parseLinkedInJob(html);
    if (!li) { p.detail_note = 'LinkedIn showed a sign-in wall'; return; }
    p.description = li.description;
    p.snippet_only = false;
    p.named = postingContacts(li.description, li.descHtml);
    if (li.poster) { p.poster = li.poster; if (!p.named.handles.includes(li.poster.handle)) p.named.handles.unshift(li.poster.handle); }
    if (li.location) p.location = li.location;
    if (li.reposted) p.reposted = true;
    if (li.posted_ms != null) { p.posted_ms = li.posted_ms; p.date_source = `linkedin page ("${li.ago}", approximate)`; p.date_trusted = true; }
    p.found_via = String(p.found_via || '').replace(', Google snippet', ', LinkedIn page');
    if (li.company && sameCo(li.company)) liNames.push(li.company);
    return;
  }
  let jp = null;
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1].trim()); jp = [].concat(j, j['@graph'] || []).flat().find(x => x && [].concat(x['@type']).includes('JobPosting')) || jp; } catch (e) {}
    if (jp) break;
  }
  if (jp) {
    const desc = stripHtml(jp.description || '');
    if (desc.length > p.description.length) { p.description = desc.slice(0, 6000); p.named = postingContacts(p.description, jp.description); p.snippet_only = false; }
    const locs = [].concat(jp.jobLocation || []).map(l => { const a = (l && l.address) || {}; return [a.addressLocality, a.addressRegion, typeof a.addressCountry === 'object' ? a.addressCountry.name : a.addressCountry].filter(Boolean).join(', '); }).filter(Boolean);
    if (locs.length) p.location = clean(locs.join('; '));
    const posted = ms(jp.datePosted);
    if (posted != null) { p.posted_ms = posted; p.date_source = 'page.datePosted (schema.org)'; p.date_trusted = true; }
    p.found_via = String(p.found_via || '').replace(', Google snippet', ', page data');
  } else if (botCheck(html.slice(0, 20000))) p.bot_check = true;
});
return [{ json: { ...state, postings, ...(liNames.length ? { li_company: liNames[0] } : {}) } }];
