// Checks the model's reply. On an error or invalid JSON, sends the request to the next slot in
// Config llm.__STEP__ (once). Otherwise passes the reply on with the model that produced it.
//@helpers
const s = $('__PICK_NODE__').first().json;
let r = $input.first().json || {};
let why = '', parsed = null;
if (r.error) why = 'error: ' + String(r.error.message || r.error).slice(0, 150);
else {
  const txt = String((((r.choices || [])[0] || {}).message || {}).content || '').replace(/```json|```/g, '').trim();
  try { const m = txt.match(/\{[\s\S]*\}/); const j = JSON.parse(m ? m[0] : txt); if (!j || j['__KEY__'] === undefined) why = 'reply missing "__KEY__"'; else parsed = j; }
  catch (e) { why = 'reply is not valid JSON'; }
}
const order = (CFG.llm.__STEP__ || []).filter(k => CFG.llm.providers[k] && slotUsable(k));   // C3: Gemini only while under its daily cap
const next = order.find(k => !s.llm_tried.includes(k));
const { llm_request, ...rest0 } = s;
// score-v23: this slot's calls in the last minute (time, tokens used), for the next call's pacing (Pick Model)
const usedTok = Number(((r || {}).usage || {}).total_tokens) || s.llm_est_tokens || 0;
const rest = { ...rest0, llm_done_slot: s.llm_slot,
  llm_hist: [...(s.llm_hist || []).filter(h => h.slot === s.llm_slot && Date.now() - h.t < 60000), { slot: s.llm_slot, model: (s.llm_request || {}).model || ((CFG.llm.providers || {})[s.llm_slot] || {}).model || '', t: Date.now(), tok: usedTok }] };   // 17 Nov: the model, for Groq's per-model daily tally
const calls = (s.llm_tried || []).length + (s.llm_shorten_count || 0) + Object.values(s.llm_busy_retries || {}).reduce((a, b) => a + b, 0);   // models tried, shortening requests and busy retries
// drafts: a LinkedIn note (or InMail) over its limit gets up to limits.shorten_requests requests to shorten it,
// on the same model. If it is still over after that, Parse Drafts builds it from the template instead.
if ('__STEP__' === 'draft') {
  const L = CFG.limits, IM = CFG.inmail || {}, max = L.linkedin_note_max_chars, target = L.linkedin_note_target_chars || max;
  const tries = s.llm_shorten_count || 0, maxTries = L.shorten_requests == null ? 2 : L.shorten_requests;
  const passOn = (resp, model, line) => [{ json: { ...rest, llm_log: [...(s.llm_log || []), line], llm_retry: false, llm_ok: true, llm_error: '',
    llm_shorten_tried: tries > 0, llm_shorten_count: tries, llm_response: resp, llm_model_used: model, llm_attempts: calls, llm_fallback_count: Math.max(0, (s.llm_tried || []).length - 1) } }];
  // a shortening reply that cannot be read: keep the last readable draft (Parse Drafts decides)
  if (tries > 0 && why) return passOn(s.llm_long_response, s.llm_long_model, `${s.llm_slot}/${s.llm_model_try} (shorten ${tries}): ${why}`);
  const over = [];
  if (!why) {
    const n = clean(parsed.linkedin_note).length;
    if (n > max) over.push(`Your linkedin_note is ${n} characters; the limit is ${max}. Rewrite it to ${target} characters or fewer. Shorten only the proof point (the sentence about experience and results).`);
    if (s.want_inmail) {
      const sl = clean(parsed.inmail_subject).length, bl = String(parsed.inmail_body || '').trim().length, bt = IM.body_target_chars || IM.body_max_chars;
      if (sl > IM.subject_max_chars) over.push(`Your inmail_subject is ${sl} characters; the limit is ${IM.subject_max_chars}. Shorten it.`);
      if (bl > IM.body_max_chars) over.push(`Your inmail_body is ${bl} characters; the limit is ${IM.body_max_chars}. Rewrite it to ${bt} characters or fewer.`);
    }
  }
  const here = `${s.llm_slot}/${s.llm_model_try}${tries ? ` (shorten ${tries})` : ''}`;
  if (over.length && tries < maxTries) {
    const ask = clean(s.draft_ask);
    const msgs = [...s.llm_body.messages, { role: 'assistant', content: JSON.stringify(parsed) },
      { role: 'user', content: `${over.join(' ')} Never shorten or change the ask${ask ? `: keep "${ask}" word for word` : ''}. Keep the greeting. Add no new facts or numbers. Return the same JSON object with the same keys; leave the other fields as they were.` }];
    return [{ json: { ...rest, llm_body: { ...s.llm_body, messages: msgs }, llm_retry: true, llm_shortening: true, llm_shorten_slot: s.llm_slot,
      llm_shorten_count: tries + 1, llm_log: [...(s.llm_log || []), `${here}: ok, over the limit (${over.length} part${over.length > 1 ? 's' : ''}); asked to shorten (${tries + 1} of ${maxTries})`],
      llm_long_response: r, llm_long_model: `${s.llm_model_try} (${s.llm_slot})` } }];
  }
  if (tries > 0) return passOn(r, `${s.llm_model_try} (${s.llm_slot})`, `${here}: ${over.length ? 'still over the limit' : 'ok, ' + clean(parsed.linkedin_note).length + ' characters'}`);
}
const log = [...(s.llm_log || []), `${s.llm_slot}/${s.llm_model_try}: ${why || 'ok'}`];
// a rate limit (429, "try spacing your requests") or an overloaded model (503, "high demand") is retried on the same
// model up to Config llm.retry_waits times, waiting longer each time, before the next model is tried (score-v10)
const waits = CFG.llm.retry_waits || [];
const busy = /\b(429|503)\b|rate.?limit|spacing your requests|too many requests|overloaded|high demand|unavailable|resource.?exhausted/i.test(why);
const n = (s.llm_busy_retries || {})[s.llm_slot] || 0;
if (why && busy && n < waits.length) return [{ json: { ...rest, llm_log: [...log.slice(0, -1), `${log[log.length - 1]} (busy: retry ${n + 1} of ${waits.length} in ${waits[n]}s)`], llm_retry: true,
  llm_same_slot: s.llm_slot, llm_backoff_s: waits[n], llm_busy_retries: { ...(s.llm_busy_retries || {}), [s.llm_slot]: n + 1 } } }];
if (why && next) return [{ json: { ...rest, llm_log: log, llm_retry: true } }];
return [{ json: { ...rest, llm_log: log, llm_retry: false, llm_ok: !why, llm_error: why,
  llm_response: r, llm_model_used: `${s.llm_model_try} (${s.llm_slot})`, llm_attempts: calls, llm_fallback_count: Math.max(0, (s.llm_tried || []).length - 1) } }];
