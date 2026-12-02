// Picks the next model slot for this LLM step (Config llm.__STEP__ order) and builds its request.
// First pass: comes from the prompt builder. Retry pass: comes from the reply check, with llm_tried set.
//@helpers
const s = $input.first().json;
const order = (CFG.llm.__STEP__ || []).filter(k => CFG.llm.providers[k] && (k === (s.llm_same_slot || s.llm_shorten_slot) || slotUsable(k)));   // C3: Gemini only while today's requests are under its cap
const tried = s.llm_tried || [];
const same = s.llm_same_slot || '';   // a rate-limit or overloaded retry stays on the same model (score-v10)
const slot = same || s.llm_shorten_slot || order.find(k => !tried.includes(k)) || order[0];   // a shortening request stays on the same model
const p = CFG.llm.providers[slot];
const req = { ...s.llm_body, model: p.model, ...(p.extra || {}) };
if (p.max_tokens) req.max_tokens = Math.max(Number(req.max_tokens) || 0, p.max_tokens);   // C3: Gemini's thinking uses the same budget as its answer
if (p.json_mode === false) delete req.response_format;
if (!p.seed || req.seed == null) delete req.seed;   // only slots that accept a seed get one
// pacing (score-v10): a slot with a tokens-a-minute limit waits this call's share of a minute first: estimated prompt
// tokens (characters / 4) plus the reply this step usually needs, over pace x tpm. Plus any back-off from a retry.
// score-v23: the reply estimate follows run 487's real replies (scoring about 300 + 450 tokens per posting, drafts about 300,
// discovery about 2,000), and the time since this slot last answered counts towards the wait (the minute's tokens refill
// while the run fetches boards, searches and pauses between companies).
const nPost = Array.isArray(s.postings) ? Math.max(1, s.postings.length) : 1;
const est = Math.ceil(JSON.stringify(req.messages || []).length / 4) + ({ score: 300 + 450 * nPost, draft: 500, discover: 2200 }['__STEP__'] || 1000);
const paceS = p.tpm ? Math.ceil(est / (p.tpm * (p.pace || 1)) * 60) : 0;
// The calls of the last minute on this slot (any step) and their real tokens: the wait is the shortest that keeps the last
// minute's tokens plus this call's estimate within pace x tpm (a sliding minute).
const now = Date.now(), seen = new Map();
const hists = [s.llm_hist || []];
for (const n of ['Check Score Reply', 'Check Draft Reply', 'Check Discover Reply', 'Check Rescore Reply']) { try { hists.push(($(n).last().json || {}).llm_hist || []); } catch (e) {} }
for (const h of hists.flat()) if (h && h.slot === slot && now - h.t < 60000) seen.set(h.t, h);
const hist = [...seen.values()].sort((a, b) => a.t - b.t);
const budget = p.tpm ? p.tpm * (p.pace || 1) : Infinity;
let paceWait = 0;
if (p.tpm) {
  const inWin = w => hist.filter(h => h.t > now + w * 1000 - 60000).reduce((a, h) => a + h.tok, 0);
  const options = [0, ...hist.map(h => Math.ceil((h.t + 60000 - now) / 1000))].filter(w => w >= 0).sort((a, b) => a - b);
  paceWait = options.find(w => inWin(w) + est <= budget);
  if (paceWait == null) paceWait = Math.min(60, paceS);
}
// at most 60 s: a longer Wait would park the run as "waiting", and the run guard only sees running runs
const wait = Math.min(60, paceWait + (s.llm_backoff_s || 0));
return [{ json: { ...s, llm_slot: slot, llm_model_try: p.model, llm_tried: (s.llm_shorten_slot || same) ? tried : [...tried, slot], llm_request: req, llm_shorten_slot: '',
  llm_same_slot: '', llm_backoff_s: 0, llm_wait_s: wait, llm_est_tokens: est, llm_hist: hist, llm_attempt_started_ms: Date.now() } }];
