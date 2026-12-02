// Model comparison on the calibration set. Runs the SAME Code-node logic as the workflow
// (src/nodes/*.js: prompt builders, gates, draft checks) against several OpenAI-compatible models.
//
//   node eval/compare_models.mjs                      # free models only (paid ones are skipped)
//   node eval/compare_models.mjs --allow-paid         # also paid models (prints a cost estimate first)
//   node eval/compare_models.mjs --models eval/models.json --inputs calibration/synthetic_inputs.json \
//        --expected calibration/synthetic_expected.json --profile my_profile.txt
//
// Keys come from environment variables named in models.json (never from files in the repo).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const flag = k => process.argv.includes(k);
const read = p => JSON.parse(fs.readFileSync(path.resolve(ROOT, p), 'utf8'));
const models = read(arg('--models', 'eval/models.json'));
const inputs = read(arg('--inputs', 'calibration/synthetic_inputs.json'));
const expected = read(arg('--expected', 'calibration/synthetic_expected.json'));
const profileFile = arg('--profile', '');
const outDir = path.resolve(ROOT, arg('--out', 'eval/out'));
fs.mkdirSync(outDir, { recursive: true });

// ---- run a workflow Code node outside n8n, with small shims for $, $input, $now and $execution ----
const helpers = fs.readFileSync(path.join(ROOT, 'src/nodes/_helpers.js'), 'utf8');
const nodeCode = (f, vars = {}) => { let c = fs.readFileSync(path.join(ROOT, 'src/nodes', f), 'utf8').replace('//@helpers\n', () => helpers); for (const [k, v] of Object.entries(vars)) c = c.split(k).join(v); return c; };
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })), last: () => ({ json: arr.at(-1) }) });
const pad = n => String(n).padStart(2, '0');
const $now = { toFormat: f => { const d = new Date(); return f.replace("yyyyMMdd'T'HHmm", `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}`).replace('yyyy-MM-dd', d.toISOString().slice(0, 10)); } };
async function runNode(file, input, refs, vars) {
  const $ = name => { if (!(name in refs)) throw new Error('no data for ' + name); return items([].concat(refs[name])); };
  const $execution = { mode: 'production' };   // run outside the editor: Config keeps the mode it is given
  const out = await new AsyncFn('$', '$input', '$now', '$execution', nodeCode(file, vars))($, items([].concat(input)), $now, $execution);
  return out.map(o => o.json);
}

const CONFIG = (await runNode('config.js', [{ mode: 'live' }], {}))[0];
if (profileFile) CONFIG.profile = fs.readFileSync(path.resolve(profileFile), 'utf8').trim();

async function chat(model, body) {
  const key = process.env[model.api_key_env] || '';
  const t0 = Date.now();
  try {
    const res = await fetch(model.base_url.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify(body) });
    const text = await res.text();
    const ms = Date.now() - t0;
    if (!res.ok) return { json: { error: { message: `HTTP ${res.status}: ${text.slice(0, 200)}` } }, ms };
    return { json: JSON.parse(text), ms };
  } catch (e) { return { json: { error: { message: String(e.message || e) } }, ms: Date.now() - t0 }; }
}
// One LLM step exactly as the workflow runs it: Pick Model -> request -> Check Reply (single slot, no fallback here)
async function llmStep(model, cfg, step, key, state) {
  const vars = { __STEP__: step, __PICK_NODE__: 'Pick', __KEY__: key };
  const [picked] = await runNode('llm_pick.js', [state], { Config: cfg }, vars);
  const resp = await chat(model, picked.llm_request);
  const [checked] = await runNode('llm_check.js', [resp.json], { Config: cfg, Pick: picked }, vars);
  return { checked, resp };
}

// Build the state the workflow has when it reaches "Build Scoring Prompt"
function stateFor(ex) {
  const c = ex.company_evidence;
  const links = {}; const candidates = (ex.search_results || []).map((r, i) => {
    const h = (r.link.match(/linkedin\.com\/in\/([^/?#]+)/i) || [])[1].toLowerCase();
    links[h] = 'https://www.linkedin.com/in/' + h;
    const text = (r.title + ' ' + r.snippet).toLowerCase();
    const mk = CONFIG.markets[c.market] || { aliases: [] };
    const words = c.company.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
    const ok = words.every(w => text.includes(w)) && (c.market === 'Remote' || mk.aliases.some(a => text.includes(a))) && !/\b(ex|former|formerly)[\s-]/.test(text);
    return { n: i + 1, title: r.title, snippet: r.snippet, link: links[h], handle: h, rungs: 'hiring_manager/team_lead', prescreen: ok, prescreen_note: ok ? 'ok' : 'failed', markets_hit: ok ? [c.market] : [] };
  });
  return { company: c.company, domain: c.domain, market: c.market, startup: !!c.startup, linkedin_name: c.company, tracks: [c.track], contact_market: c.market, contact_track: c.track, contact_markets: [c.market], contact_tracks: [c.track],
    postings: ex.postings.map(p => ({ ...p, url: `https://${c.domain}/jobs/${p.job_id}`, track: c.track, market_rank: 0, age_days: 3 })),
    candidates, links, searches_run: [{ group: 0, rungs: ['hiring_manager', 'team_lead'], results: candidates.length, plausible: candidates.filter(x => x.prescreen).length }],
    holds: [], stats: { serper_searches: 1, llm_calls: 0 } };
}

const PRICE = m => ({ in: Number(m.price_in_per_mtok || 0), out: Number(m.price_out_per_mtok || 0) });
const approxTokens = s => Math.ceil(String(s).length / 4);
const results = [];
const draftsToRate = [];
const only = arg('--only', '');
for (const model of models) {
  if (only ? !model.label.toLowerCase().includes(only.toLowerCase()) : model.disabled_by_default) continue;
  if (model.paid && !(Number(model.price_in_per_mtok) > 0)) { console.log(`skip ${model.label}: set its price first`); continue; }
  if (model.paid && !flag('--allow-paid')) { console.log(`skip ${model.label}: paid (run with --allow-paid after checking the estimate)`); continue; }
  if (!process.env[model.api_key_env] && !model.no_key) { console.log(`skip ${model.label}: set ${model.api_key_env}`); continue; }
  if (model.paid) {
    const est = inputs.length * (PRICE(model).in * 4500 + PRICE(model).out * 900) / 1e6 * 1.6;
    console.log(`${model.label}: estimated cost for this run about $${est.toFixed(3)}`);
  }
  const cfg = { ...CONFIG, llm: { ...CONFIG.llm, providers: { eval: { base_url: model.base_url, model: model.model, json_mode: model.json_mode !== false, extra: model.extra || {} } }, score: ['eval'], draft: ['eval'] } };
  const r = { label: model.label, model: model.model, paid: !!model.paid, roles: 0, agree: 0, blockers_expected: 0, blockers_caught: 0, false_blocks: 0,
    contact_agree: 0, contact_expected: 0, json_ok: 0, json_calls: 0, drafts: 0, drafts_pass: 0, latency: [], cost: 0, tokens_in: 0, tokens_out: 0, confusion: [] };
  for (const ex of inputs) {
    const st = stateFor(ex);
    const [prompted] = await runNode('build_scoring_prompt.js', [st], { Config: cfg });
    const { checked: scored, resp } = await llmStep(model, cfg, 'score', 'postings', prompted);
    r.latency.push(resp.ms); r.json_calls++;
    const u = resp.json.usage || {};
    const tin = u.prompt_tokens || approxTokens(JSON.stringify(prompted.llm_body.messages)), tout = u.completion_tokens || approxTokens(JSON.stringify(resp.json.choices || ''));
    r.tokens_in += tin; r.tokens_out += tout; r.cost += (tin * PRICE(model).in + tout * PRICE(model).out) / 1e6;
    const [gated] = await runNode('score_gates.js', [scored], { Config: cfg });
    if (scored.llm_ok) r.json_ok++;
    const held = Object.fromEntries((gated.holds || []).map(h => [h.role, h]));
    for (const exp of expected.filter(e => e.example_id === ex.example_id)) {
      const p = st.postings.find(x => x.job_id === exp.job_id);
      const cand = (gated.candidates_out || []).find(x => x.job_id === exp.job_id);
      const role = (gated.roles_out || []).find(x => x.job_id === exp.job_id);   // every role that passed fit + eligibility
      const h = held[p.title];
      // the outcome the gates produced: A / B (a Pipeline row, with or without a contact) or Skip (eligibility or low fit)
      const got = role ? role.tier : 'Skip';
      const disq = !!h && h.stage === 'eligibility';
      r.roles++;
      if (got === exp.expected_tier) r.agree++;
      r.confusion.push(`${exp.job_id}: expected ${exp.expected_tier}, got ${got}${gated.parse_failed ? ' (parse failed)' : ''}`);
      if (exp.expected_disqualified) { r.blockers_expected++; if (disq) r.blockers_caught++; } else if (disq) r.false_blocks++;
      if (exp.expected_contact) { r.contact_expected++; if (cand && cand.linkedin_url === st.candidates[exp.expected_contact - 1].link) r.contact_agree++; }
      // drafts for rows that passed every gate (LinkedIn note; email too, to test both limits)
      if (cand) {
        const row = { ...cand, channel: 'email', email: 'test@example.com', variant_id: '1', hunter_credits: 0, holds: [] };
        const [dp] = await runNode('build_draft_prompt.js', [row], { Config: cfg });
        const { checked: drafted, resp: dr } = await llmStep(model, cfg, 'draft', 'linkedin_note', dp);
        r.latency.push(dr.ms); r.json_calls++;
        const du = dr.json.usage || {};
        const din = du.prompt_tokens || approxTokens(JSON.stringify(dp.llm_body.messages)), dout = du.completion_tokens || 200;
        r.tokens_in += din; r.tokens_out += dout; r.cost += (din * PRICE(model).in + dout * PRICE(model).out) / 1e6;
        const [checked] = await runNode('parse_draft.js', [drafted], { Config: cfg });
        r.drafts++;
        const tr = checked.row_result.outreach_row;
        if (tr) r.drafts_pass++;
        const parse = (() => { try { const t = dr.json.choices[0].message.content; return JSON.parse(t.match(/\{[\s\S]*\}/)[0]); } catch (e) { return {}; } })();
        if (drafted.llm_ok) r.json_ok++;
        draftsToRate.push({ model: model.label, job_id: exp.job_id, check: tr ? 'pass' : (checked.row_result.holds.at(-1) || {}).reason || 'fail',
          linkedin_note: parse.linkedin_note || '', email: (parse.email_subject || '') + ' / ' + (parse.email_body || ''), specificity_1to5: '', accuracy_1to5: '' });
      }
    }
  }
  r.avg_latency_s = r.latency.length ? Math.round(r.latency.reduce((a, b) => a + b, 0) / r.latency.length / 100) / 10 : 0;
  r.cost_per_company = r.cost / inputs.length;
  results.push(r);
  console.log(`${model.label}: tiers ${r.agree}/${r.roles}, blockers ${r.blockers_caught}/${r.blockers_expected}, JSON ${r.json_ok}/${r.json_calls}`);
}

// ---- optional manual ratings (fill eval/out/drafts_to_rate.csv, save as ratings.csv) ----
const csv = rows => [Object.keys(rows[0] || { model: '' }).join(',')].concat(rows.map(r => Object.values(r).map(v => '"' + String(v).replace(/"/g, '""').replace(/\n/g, ' ') + '"').join(','))).join('\n');
if (draftsToRate.length) fs.writeFileSync(path.join(outDir, 'drafts_to_rate.csv'), csv(draftsToRate));
const ratings = {};
const ratingsFile = path.join(outDir, 'ratings.csv');
if (fs.existsSync(ratingsFile)) {
  const lines = fs.readFileSync(ratingsFile, 'utf8').trim().split(/\r?\n/).slice(1);
  for (const l of lines) {
    const cells = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(c => c.replace(/,$/, '').replace(/^"|"$/g, ''));
    const [m, , , , , spec, acc] = cells; if (!m) continue;
    ratings[m] ??= []; if (spec) ratings[m].push((Number(spec) + Number(acc || spec)) / 2);
  }
}

// ---- report ----
const pctS = (a, b) => b ? `${a}/${b} (${Math.round(100 * a / b)}%)` : 'n/a';
let md = `# Model comparison\n\nCalibration set: ${inputs.length} companies, ${expected.length} roles. Same prompts and gates as the workflow (prompt ${CONFIG.prompt_version}).\n\n`;
md += '| Model | Tier agreement | Blockers caught | False blocks | Contact pick | Valid JSON | Drafts pass checks | Draft rating (1-5) | Avg latency | Cost / company |\n|---|---|---|---|---|---|---|---|---|---|\n';
for (const r of results) {
  const rt = ratings[r.label]; const rating = rt && rt.length ? (rt.reduce((a, b) => a + b, 0) / rt.length).toFixed(1) : 'rate in CSV';
  md += `| ${r.label} (${r.model}) | ${pctS(r.agree, r.roles)} | ${pctS(r.blockers_caught, r.blockers_expected)} | ${r.false_blocks} | ${pctS(r.contact_agree, r.contact_expected)} | ${pctS(r.json_ok, r.json_calls)} | ${pctS(r.drafts_pass, r.drafts)} | ${rating} | ${r.avg_latency_s}s | ${r.paid ? '$' + r.cost_per_company.toFixed(4) : '$0 (free tier)'} |\n`;
}
const ranked = [...results].sort((a, b) => b.agree - a.agree || b.blockers_caught - a.blockers_caught || b.json_ok / b.json_calls - a.json_ok / a.json_calls || a.cost_per_company - b.cost_per_company || a.avg_latency_s - b.avg_latency_s);
if (ranked.length) {
  const best = ranked[0];
  md += `\n**Recommendation rule:** most tier agreement, then most blockers caught, then valid JSON, then cost, then latency.\n**Top on this run:** ${best.label} (${best.model}).\n`;
  const g = results.find(r => /gemini/i.test(r.label)), q = results.find(r => /groq/i.test(r.label));
  if (g && q) md += `\n**Gemini vs Groq:** ${q.agree >= g.agree && q.blockers_caught >= g.blockers_caught && q.json_ok / q.json_calls >= g.json_ok / g.json_calls ? 'Groq matches or beats Gemini on accuracy, so swapping is safe and gives higher daily free limits.' : 'Groq is less accurate than Gemini on this set, so keep Gemini unless you hit its daily limit.'} The workflow can use different models per step: set the order in llm.score and llm.draft in Config.\n`;
  const bestDraft = [...results].sort((a, b) => ((ratings[b.label] || []).length ? 1 : 0) - ((ratings[a.label] || []).length ? 1 : 0) || (b.drafts_pass / (b.drafts || 1)) - (a.drafts_pass / (a.drafts || 1)) || a.cost_per_company - b.cost_per_company)[0];
  md += `\n**Per step:** best for scoring = ${best.label}; best for drafts = ${bestDraft.label} (by your draft ratings when present, then drafts passing checks, then cost).\n`;
}
md += '\n## Per-role outcomes\n\n' + results.map(r => `### ${r.label}\n` + r.confusion.map(c => '- ' + c).join('\n')).join('\n\n') + '\n';
fs.writeFileSync(path.join(outDir, 'report.md'), md);
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log('\nWrote ' + path.relative(ROOT, path.join(outDir, 'report.md')) + (draftsToRate.length ? ' and drafts_to_rate.csv' : ''));
