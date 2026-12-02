// MERGE CONTACT (reused from the Partner agent): combine the chosen person + Hunter Email Finder
// + Hunter Enrichment, and check that Hunter's data describes the SAME person we picked from Google.
// Hunter calls spend credits, so they are never retried; an error is logged to Holds instead.
//@helpers
const p = $('Loop Contacts').first().json;
const finderRaw = $('Find Email (Hunter)').first().json || {};
const enrichRaw = $input.first().json || {};
const f = finderRaw.data || {};
const e = (!enrichRaw._enrich_skipped && enrichRaw.data) || {};
const holds = [];
// a 404 / "not found" from Hunter is its normal "no email found" answer (18 Nov 2026), not a lookup error: no Holds row
const notFound = x => /\b404\b|not[_ ]?found/i.test(String((x && (x.message || x.description || x.httpCode || x.code)) || x || '')) || /\b404\b/.test(String((x && (x.httpCode || x.status || x.statusCode)) || ''));
if (finderRaw.error && !notFound(finderRaw.error)) holds.push(holdRow(p.company, p.role, 'email lookup', 'Hunter Email Finder error (not retried; continued as LinkedIn only): ' + String(finderRaw.error.message || finderRaw.error).slice(0, 150), p.domain, p.job_link));
if (enrichRaw.error && !notFound(enrichRaw.error)) holds.push(holdRow(p.company, p.role, 'email lookup', 'Hunter Enrichment error (not retried): ' + String(enrichRaw.error.message || enrichRaw.error).slice(0, 150), p.domain, p.job_link));

const coreOf = h => String(h || '').replace(/-[0-9a-f]{6,}$/i, '').replace(/-\d+$/, '');
const STOP = new Set(['and', 'of', 'the', 'at', 'for', 'in', '&', '-', 'manager', 'senior', 'lead']);
const words = t => String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w));
const emp = e.employment || {};
const hunterLoc = e.location || [e.geo && e.geo.city, e.geo && e.geo.country].filter(Boolean).join(', ');
const hunterLi = f.linkedin_url || (e.linkedin && e.linkedin.handle) || '';
const hunterTitle = f.position || emp.title || '';

// 1. LinkedIn: same profile?
const gH = handleOf(p.linkedin_url), hH = hunterLi ? (handleOf(hunterLi) || lc(hunterLi).replace(/\/+$/, '')) : '';
const liMatch = hH ? (coreOf(gH) === coreOf(hH)) : null;
// 2. Location: Hunter's location inside the contact's market?
const mk = CFG.markets[p.contact_market] || { aliases: [] };
const cc = lc(e.geo && e.geo.countryCode);
const locMatch = hunterLoc ? (p.contact_market === 'Remote' ? true : ((cc && mk.gl && cc === mk.gl) || mk.aliases.some(n => hasWord(hunterLoc, n)))) : null;
// 3. Title: do the two titles share a meaningful word?
const gw = new Set(words(p.contact_role));
const titleMatch = hunterTitle ? words(hunterTitle).some(w => gw.has(w)) : null;

const emailDomain = f.email ? lc(f.email.split('@')[1] || '') : '';
const domainOk = !f.email || !p.domain || emailDomain === p.domain || emailDomain.endsWith('.' + p.domain);
let check;
if (!f.email) check = 'No email found';
else if (!p.domain) check = `Check: email is at ${emailDomain}; no Website Domain in Target Companies to confirm it`;
else if (!domainOk) check = `Check: email is at ${emailDomain}, not ${p.domain}`;
else if (liMatch === false) check = 'Check: Hunter links this email to a different LinkedIn (' + hunterLi + ')';
else if (locMatch === false) check = 'Check: Hunter shows ' + hunterLoc + ', not ' + p.contact_market;
else if (liMatch && locMatch) check = 'Verified: LinkedIn + location match';
else if (liMatch) check = 'Verified: LinkedIn match';
else if (locMatch) check = 'Likely: location matches' + (titleMatch ? ' + title' : '');
else if (titleMatch) check = 'Likely: title matches';
else if (titleMatch === false) check = 'Check: Hunter title is "' + hunterTitle + '"';
else check = 'Unverified: no Hunter data to compare';
if (contactNoTitle(p.contact_role)) check = 'Check: no job title shown. ' + check;   // 19 Nov 2026: a LinkedIn tagline, not a title

// Phone: Hunter's Email Finder (phone_number) or enrichment (phone). A number that came with an email
// is only as reliable as that email's match, so it is flagged unless contact_check passed.
const enrichedByProfile = !f.email && !enrichRaw._enrich_skipped && !enrichRaw.error;   // enriched by LinkedIn handle
let phone = '', phone_source = '';
if (f.phone_number) { phone = String(f.phone_number); phone_source = 'Hunter Email Finder'; }
else if (e.phone) { phone = String(e.phone); phone_source = enrichedByProfile ? 'Hunter enrichment (LinkedIn profile)' : 'Hunter enrichment (email)'; }
if (phone && !enrichedByProfile && !CFG.contact_check_pass.some(x => check.startsWith(x))) phone_source += ' - unconfirmed, see Contact Check';

const v = f.verification || {};
const credits = (f.email ? 1 : 0) + (e && Object.keys(e).length ? 0.2 : 0);
return [{ json: { ...p,
  email: f.email || '',
  email_status: v.status || (f.email ? 'unknown' : (finderRaw.error && !notFound(finderRaw.error) ? 'lookup error' : 'not found')),   // 19 Nov 2026: a 404 is 'not found'
  email_verified_at: v.date || '',
  email_score: f.score || '',
  contact_check: check,
  phone, phone_source,
  hunter_location: hunterLoc,
  hunter_credits: credits,
  pre_holds: [...(p.pre_holds || []), ...holds]
} }];
