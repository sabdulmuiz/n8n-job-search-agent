// Check the drafts (length limits, placeholders, numbers that are not in the profile or posting)
// and build the Outreach row. A draft that fails a check is held, never written half-empty
// (the role is still in Pipeline). Linked Pipeline ID is filled in by Build Run Output.
//@helpers
const p = $input.first().json;            // state + the reply chosen by Check Draft Reply
const r = p.llm_response || {};
const holds = [...(p.holds || [])];
const contact = { name: p.contact_name, role: p.contact_role, linkedin_url: p.linkedin_url, email: p.email || '', email_status: p.email_status || '' };
const hold = why => { holds.push(holdRow(p.company, p.role, 'drafting', `Tier ${p.tier}, contact ${p.contact_name}: ${why}. The role is in Pipeline.`, p.domain, p.job_link));
  return [{ json: { row_result: { outreach_row: null, holds, llm_calls: p.llm_attempts || 1, llm_fallbacks: p.llm_fallback_count || 0, llm_shortened: p.llm_shorten_count || (p.llm_shorten_tried ? 1 : 0), hunter_credits: p.hunter_credits || 0, hunter_lookup: !!p.hunter,
    job_link: p.job_link, no_draft: 'draft failed a check (see Holds)', contact } } }]; };
if (!p.llm_ok) return hold('parse failed (' + (p.llm_log || []).join('; ') + ')');
let m;
try { const txt = String((((r.choices || [])[0] || {}).message || {}).content || '').replace(/```json|```/g, '').trim(); const j = txt.match(/\{[\s\S]*\}/); m = JSON.parse(j ? j[0] : txt); }
catch (e) { return hold('parse failed: draft is not valid JSON'); }
// plain characters: straight quotes and normal hyphens (the model sometimes writes typographic ones)
const plain = t => String(t || '').replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s*[\u2012-\u2015]\s*/g, ' - ').replace(/[\u2010\u2011]/g, '-').replace(/\u2026/g, '...').replace(/\u00A0/g, ' ');
// a team named as the contact's own, when their team is not verified (outreach-v5): "on your team" becomes "at
// <company>", and a sentence that gives them a team ("Your Security Squad's focus...") is dropped
const TEAM_CLAIM = /\byour\s+(?:[\p{L}&'-]+\s+){0,3}?(?:team|squad|tribe|department|unit|group|org|organi[sz]ation|function)\b|\byour\s+team'?s?\b/iu;
const teamFixed = [];
const unteam = t => {
  if (p.team_verified !== false || !t) return t;
  let out = String(t).replace(/\bon your (?:team|squad)\b/gi, () => { teamFixed.push('on your team'); return 'at ' + p.company; });
  out = out.split(/(?<=[.!?])(\s+)/).filter(x => { if (/\S/.test(x) && TEAM_CLAIM.test(x)) { teamFixed.push(clean(x)); return false; } return true; }).join('');
  return out.replace(/[ \t]{2,}/g, ' ').replace(/ +\n/g, '\n').trim();
};
// score-v10 (outreach-v6): a sentence that gives the candidate a goal or motivation ("my goal to...", "I want to..."), or
// describes their work in words the profile does not use ("my work building AI-driven outreach tools"), is removed and
// Notes name it. The greeting, the "I applied" line and the ask are never touched. Then any sign-off the model wrote is
// replaced by the sender's name on its own line.
const GOAL = /\b(?:my|our)\s+(?:goal|ambition|aim|aspiration|dream|mission|passion|plan)s?\b|\bI(?:'m| am)?\s+(?:want|hope|aim|aspire|plan|intend|wish|dream)(?:ing)?\s+to\b|\bI(?:'m| am)\s+(?:passionate|eager|keen)\b|\bI(?:'d| would) love to\b|\b(?:excites?|motivates?|inspires?|energi[sz]es?|appeals to)\s+me\b|\bI(?:'m| am)\s+(?:excited|motivated|inspired|drawn)\b|\bdrawn to\b|\bmy (?:interest|curiosity) in\b/i;
const CLAIM = /\b(?:my|I(?:'ve| have)?)\s+(?:own\s+)?(?:work|experience|background|track record|expertise|skills?|career|time)\b/i;
const STOP = new Set('my i i\'ve have has had the a an and or with for to of in at on by from as is are was were be been this that these those which where what also very strong deep hands own work experience background track record expertise skill skills career time role roles team teams company years year'.split(' '));
const stem = w => ({ built: 'build', grew: 'grow', led: 'lead', ran: 'run', won: 'win', sold: 'sell' })[w] || w.slice(0, 5);
const known = new Set(lc(p.profile_text || '').split(/[^a-z0-9]+/).filter(Boolean).map(stem));
const unsupported = sent => {
  const at = sent.search(CLAIM); if (at < 0) return false;
  const words = lc(sent.slice(at)).split(/[^a-z]+/).filter(w => w.length > 1 && !STOP.has(w));
  if (!words.length) return false;
  return words.filter(w => known.has(stem(w))).length / words.length < 0.8;
};
// sponsor-v1: a draft never mentions visas, sponsorship, the right to work or immigration (removed wherever it appears)
const VISA = /\bvisas?\b|\bsponsor(?:ship|ed|ing|s)?\b|\bright to work\b|\bwork (?:permit|authori[sz]ation)\b|\bimmigration\b|\bresidency\b|\biqama\b|\bgraduate route\b/i;
// C3: the company's own name and the role's title are not visa words ("I applied for the Business Analyst role at Visa")
const NAMES = [p.company, p.linkedin_name, p.role, p.role_short].map(clean).filter(Boolean).sort((a, b) => b.length - a.length);
const unnamed = c => NAMES.reduce((t, n) => t.replace(new RegExp('(^|[^\\p{L}])' + esc(n) + '(?=$|[^\\p{L}])', 'giu'), '$1 '), c);
const removed = [];
const keepSafe = (t, isAsk) => {
  if (!t) return t;
  const parts = String(t).split(/(?<=[.!?])(\s+)/);
  return parts.filter(x => {
    const c = clean(x);
    if (c && VISA.test(unnamed(c)) && !(clean(p.draft_ask) && c.includes(clean(p.draft_ask)))) { removed.push(c); return false; }
    if (!c || /^(hi|hello|dear)\b/i.test(c) || /\bI(?:'ve| have)? applied\b/i.test(c) || (clean(p.draft_ask) && c.includes(clean(p.draft_ask)))) return true;
    if (GOAL.test(c) || unsupported(c)) { removed.push(c); return false; }
    // outreach-v7: relocation only for a role in relocation_markets; a sentence offering it elsewhere is removed
    if (/\brelocat/i.test(c) && !relocates(p.market)) { removed.push(c); return false; }
    return true;
  }).join('').replace(/[ \t]{2,}/g, ' ').replace(/ +\n/g, '\n').trim();
};
const SENDER = CFG.sender_first_name;
const SIGNOFF = new RegExp('(?:\\s*(?:[-–—]\\s*)?(?:(?:best|thanks|thank you|regards|kind regards|best regards|many thanks|cheers|signed)[,!.]?\\s*)?(?:[-–—]\\s*)?' + esc(SENDER) + '\\.?\\s*)+$', 'i');
const unsign = t => String(t || '').replace(SIGNOFF, '').replace(/\s*(?:best|thanks|regards|kind regards|cheers)[,!.]?\s*$/i, '').trim();
const signNote = t => unsign(t) + '\n' + SENDER, signBody = t => unsign(t) + '\n\n' + SENDER;
// outreach-v17: the checks above never leave a draft without its opening line. A draft that started with a greeting and lost
// it (a whole sentence removed) is rebuilt from the template below; Notes say so.
const GREET = /^\s*(?:hi|hello|dear)\b/i;
const lostOpen = [];
const safeOpen = (raw, label) => { const t = keepSafe(unteam(raw)); if (GREET.test(raw) && !GREET.test(t)) lostOpen.push(label); return t; };
let note = clean(safeOpen(plain(m.linkedin_note), 'LinkedIn note'));
const subj = clean(plain(m.email_subject));
let bodyTxt = safeOpen(plain(m.email_body).trim(), 'email');
const wantEmail = p.channel === 'email';
if (!note) return hold('parse failed: no LinkedIn note');
if (!clean(p.draft_ask)) return hold(`no ask set for Ask Variant ${p.variant_id} (Config ab_test.asks, keys 1 and 2)`);
// still over the limit after the shortening requests: code builds it from the template (always fits)
const fromTemplate = [];
const tmpl = { first: clean(p.contact_name).split(' ')[0], role: clean(p.role_short || shortRole(p.role)), company: clean(p.company), personal: personalLine(note), proof: proofFor(p.track), ask: clean(p.draft_ask) };
note = unsign(note);
// B2 (outreach-v9): the draft must use the role's own track proof point: all its numbers, or (a proof point with no
// number) most of its words. A note, email or InMail without it is rebuilt from the template, which carries it.
const PROOF_STOP = new Set('the and for with from that this into over across my at in on of to a an i i\'ve have has had'.split(' '));
const proofWords = t => lc(t).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !PROOF_STOP.has(w));
const usesProof = t => {
  const pp = clean(p.proof_point); if (!pp || !t) return true;
  const need = numbersIn(pp);
  if (need.length) { const have = new Set(numbersIn(t)); return need.every(n => have.has(n)); }
  const w = proofWords(pp), have = new Set(proofWords(t));
  return !w.length || w.filter(x => have.has(x)).length / w.length >= 0.6;
};
if (p.proof_point) tmpl.proof = clean(p.proof_point);
const noProof = [];
const noteMax = CFG.limits.linkedin_note_max_chars - SENDER.length - 1;   // room for the name on its own line
const noteWas = note.length;
if (note.length > noteMax) { note = templateNote({ ...tmpl, max: noteMax }); fromTemplate.push(`LinkedIn note (the model's was ${noteWas} characters)`); }
note = signNote(note);
if (wantEmail && (!subj || !bodyTxt)) return hold('parse failed: email missing');
const words = bodyTxt.split(/\s+/).filter(Boolean).length;
if (wantEmail && words > CFG.limits.email_max_words) return hold(`email is ${words} words (limit ${CFG.limits.email_max_words})`);
// InMail (Tier A, no verified email): checked like the note; one that fails is left out and Notes say why
const IM = CFG.inmail || {};
let imSubj = clean(plain(m.inmail_subject)), imBody = p.want_inmail ? safeOpen(plain(m.inmail_body).trim(), 'InMail') : '', imWhy = '';
if (p.want_inmail) {
  if (!imSubj || !imBody) imWhy = 'InMail missing from the reply';
  else if (imSubj.length > IM.subject_max_chars || imBody.length > IM.body_max_chars) {
    const t = templateInMail({ ...tmpl, sender: CFG.sender_first_name, subjMax: IM.subject_max_chars, bodyMax: IM.body_max_chars });
    fromTemplate.push(`InMail (the model's was ${imSubj.length > IM.subject_max_chars ? 'subject ' + imSubj.length : imBody.length} characters)`);
    imSubj = t.subject; imBody = t.body;
  }
  if (imBody) imBody = signBody(imBody);
  if (imBody.length > IM.body_max_chars) imBody = imBody.slice(0, IM.body_max_chars);
} else { imSubj = ''; imBody = ''; }
const all = note + ' ' + subj + ' ' + bodyTxt;
if (/\[[^\]]*\]|\{\{|<[a-z]+>/i.test(all)) return hold('draft contains a placeholder');
// every number in the drafts must appear in the profile, the template, the ask or the posting
const nums = s => (String(s).match(/\d[\d,.]*\d|\d/g) || []).map(x => x.replace(/,/g, '').replace(/\.$/, ''));
const allowed = new Set(nums(p.allowed_text));
const bad = nums(all).filter(n => !allowed.has(n));
if (bad.length) return hold('draft uses a number not in the profile or posting: ' + [...new Set(bad)].join(', '));
// B2: after the number check (an invented number is still held), a note or email without the role's proof point is rebuilt
if (!usesProof(unsign(note))) { noProof.push('LinkedIn note'); note = signNote(templateNote({ ...tmpl, max: noteMax })); }
if (wantEmail && !usesProof(bodyTxt)) { noProof.push('email'); bodyTxt = templateInMail({ ...tmpl, sender: '', subjMax: 80, bodyMax: 5000 }).body.trim(); }
if (p.want_inmail && !imWhy) {
  const imAll = imSubj + ' ' + imBody;
  const imBad = nums(imAll).filter(n => !allowed.has(n));
  if (/\[[^\]]*\]|\{\{|<[a-z]+>/i.test(imAll)) imWhy = 'InMail contains a placeholder';
  else if (imBad.length) imWhy = 'InMail uses a number not in the profile or posting: ' + [...new Set(imBad)].join(', ');
}
if (p.want_inmail && !imWhy && !usesProof(imBody)) { noProof.push('InMail'); const t = templateInMail({ ...tmpl, sender: CFG.sender_first_name, subjMax: IM.subject_max_chars, bodyMax: IM.body_max_chars }); imSubj = imSubj || t.subject; imBody = signBody(t.body); }
if (lostOpen.includes('LinkedIn note')) note = signNote(templateNote({ ...tmpl, max: noteMax }));
if (wantEmail && lostOpen.includes('email')) bodyTxt = templateInMail({ ...tmpl, sender: '', subjMax: 80, bodyMax: 5000 }).body.trim();
if (p.want_inmail && !imWhy && lostOpen.includes('InMail')) { const t = templateInMail({ ...tmpl, sender: CFG.sender_first_name, subjMax: IM.subject_max_chars, bodyMax: IM.body_max_chars }); imSubj = imSubj || t.subject; imBody = signBody(t.body); }
// outreach-v17: employer and school names spelt as in the profile
const nameFixes = [];
const spell = t => { const r = fixProfileNames(t); nameFixes.push(...r.fixed); return r.text; };
note = spell(note); bodyTxt = spell(bodyTxt); imBody = spell(imBody); imSubj = spell(imSubj);
const inmail = p.want_inmail && !imWhy ? `InMail\nSubject: ${imSubj}\n\n${imBody}` : '';

const row = {
  'Name': p.contact_name, 'Company': p.company, 'Their Role': p.contact_role, 'Type': p.outreach_type || 'Hiring team',
  'Market': p.market, 'Channel': wantEmail ? 'Email' : 'LinkedIn',
  'Date Sent': '', 'Replied?': '', 'Reply Date': '', 'Outcome': '',
  'Notes': `${p.channel_note && !wantEmail ? 'LinkedIn only (' + p.channel_note + '). ' : ''}Draft for ${p.role}${inmail ? ' (connection note, and an InMail in Email / InMail (draft))' : ''}: review, then send yourself.${imWhy ? ' No InMail: ' + imWhy + '.' : ''}${fromTemplate.length ? ` ${fromTemplate.join(' and ')}: draft built from template, after ${p.llm_shorten_count || 0} request${(p.llm_shorten_count || 0) === 1 ? '' : 's'} to shorten it.` : ''}${noProof.length ? ` ${noProof.join(', ')} built from the template: the model's did not use the ${p.track} proof point.` : ''}${teamFixed.length ? ` Team line removed: ${p.contact_name}'s team is not verified ("${teamFixed[0].slice(0, 80)}").` : ''}${lostOpen.length ? ` ${lostOpen.join(', ')} built from the template: a check removed the opening line.` : ''}${nameFixes.length ? ` Spelling put right: ${[...new Set(nameFixes.map(([a, b]) => `"${a}" -> "${b}"`))].join(', ')}.` : ''}${removed.length ? ` Removed from the draft (not in your profile, or a goal you did not state): "${[...new Set(removed)].join('"; "')}".` : ''}`,
  'LinkedIn Profile': p.linkedin_url, 'Email': p.email || '',
  'Email Status': p.email ? `${p.email_status}${p.email_verified_at ? ' (' + String(p.email_verified_at).slice(0, 10) + ')' : ''}` : (p.email_status || 'not checked'),
  'Phone': p.phone || (p.hunter ? 'none found' : 'not checked'),
  'Phone Source': p.phone ? p.phone_source : (p.hunter ? 'Hunter' : (p.hunter_note || 'not checked')),
  'Contact Check': p.contact_check || 'not checked',
  'Contact Source': [p.contact_rung, p.match_reason].filter(Boolean).join(': ') || 'search',
  'Ask Variant': p.variant_id, 'LinkedIn Note (draft)': note, 'Email / InMail (draft)': wantEmail ? `Subject: ${subj}\n\n${signBody(bodyTxt)}` : inmail,
  'Follow-up Sent': '', 'Run ID': CFG.run_id, 'Follow-up (draft)': ''
};
return [{ json: { row_result: { outreach_row: row, holds, llm_calls: p.llm_attempts || 1, llm_fallbacks: p.llm_fallback_count || 0, llm_shortened: p.llm_shorten_count || (p.llm_shorten_tried ? 1 : 0), hunter_credits: p.hunter_credits || 0, hunter_lookup: !!p.hunter,
  channel: p.channel, priority_rank: p.priority_rank, job_link: p.job_link, contact, draft_model: p.llm_model_used, ask_kind: p.outreach_kind } } }];
