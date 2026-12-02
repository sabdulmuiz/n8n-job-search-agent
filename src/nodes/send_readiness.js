// SEND READINESS (code), adapted from Tim Scheuer's prepare_sequence.mjs (MIT).
// channel = "email" only if the email is verified (valid, recent) AND contact_check passes.
// Catch-all, unknown or no email = "linkedin_only". Suppressed or already-contacted people are not drafted
// (the role is still in Pipeline; the hold says why there is no Outreach row).
//@helpers
const p = $input.first().json;
if (p.sentinel) return [{ json: { sentinel: true, ready: false } }];
const supEmails = new Set(readRows('Read Suppression').filter(r => lc(cellOf(r, 'Type')) === 'email').map(r => lc(cellOf(r, 'Value'))));
const holds = [...(p.pre_holds || [])];
const email = p.email || '';
const email_status = p.email_status || p.hunter_note || 'not checked';

// gates that stop the draft
const reasons = [];
if (!['A', 'B'].includes(p.tier)) reasons.push('tier gate not passed');
if (p.eligibility_flags) reasons.push('eligibility flag present');
if (!p.linkedin_url) reasons.push('no contact');
if (p.other_no_draft) reasons.push(p.other_no_draft);
if (p.suppressed) reasons.push(p.suppressed.startsWith('already') ? p.suppressed : 'suppressed: ' + p.suppressed);
if (email && supEmails.has(lc(email))) reasons.push('suppressed: email on Suppression list');
if (reasons.length) {
  holds.push(holdRow(p.company, p.role, 'outreach', `Tier ${p.tier} (fit ${p.fit_score}), contact ${p.contact_name}: no draft, ` + reasons.join('; ') + '. The role is in Pipeline.', p.domain, p.job_link));
  return [{ json: { ...p, ready: false, holds, no_draft: reasons.join('; ') } }];
}

// channel decision
const why = [];
const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
if (!emailOk) why.push(email_status);
else {
  if (p.email_status !== 'valid') why.push('email status ' + p.email_status);
  const t = Date.parse(p.email_verified_at || '');
  const age = Number.isFinite(t) ? (CFG.started_ms - t) / 86400000 : NaN;
  if (!(age >= -1 && age <= CFG.max_verification_age_days)) why.push('verification missing or older than ' + CFG.max_verification_age_days + ' days');
  if (!CFG.contact_check_pass.some(x => String(p.contact_check || '').startsWith(x))) why.push('contact_check: ' + (p.contact_check || 'none'));
}
const channel = why.length ? 'linkedin_only' : 'email';
return [{ json: { ...p, ready: true, channel, channel_note: why.join('; '), email_status, holds } }];
