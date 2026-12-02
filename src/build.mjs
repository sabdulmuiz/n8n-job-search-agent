// Builds workflow/job_search_agent.json from the Code-node sources in src/nodes.
// Usage: node src/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src', 'nodes');
const helpers = fs.readFileSync(path.join(SRC, '_helpers.js'), 'utf8');
const careers = fs.readFileSync(path.join(SRC, '_careers.js'), 'utf8');   // score-v20: careers-site readers (Parse Jobs, Board Check)
const sources = fs.readFileSync(path.join(SRC, '_sources.js'), 'utf8');
const inbox = fs.readFileSync(path.join(SRC, '_inbox.js'), 'utf8');   // Batch E3: inbox tracking and the Outreach sync   // score-v21: job sources (alert emails, Apify, JSearch, LinkedIn search)
const code = (file, vars = {}) => {
  let s = fs.readFileSync(path.join(SRC, file), 'utf8').replace('//@helpers\n', () => helpers).replace('//@careers\n', () => careers).replace('//@sources\n', () => sources).replace('//@inbox\n', () => inbox);
  for (const [k, v] of Object.entries(vars)) s = s.split(k).join(v);
  return s;
};
const uuid = name => { const h = crypto.createHash('md5').update('job-search-agent:' + name).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };

function workflow(name) {
  const nodes = [], connections = {};
  const add = (n) => { nodes.push({ id: uuid(name + n.name), ...n }); return n.name; };
  const link = (from, to, out = 0, input = 0) => {
    connections[from] ??= { main: [] };
    while (connections[from].main.length <= out) connections[from].main.push([]);
    connections[from].main[out].push({ node: to, type: 'main', index: input });
  };
  return { nodes, connections, add, link };
}

// ---------- node factories ----------
const CFG = `$('Config').first().json`;
const codeNode = (name, file, pos, vars, extra = {}) => ({ name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos, parameters: { jsCode: code(file, vars) }, ...extra });
const ifNode = (name, expr, pos) => ({ name, type: 'n8n-nodes-base.if', typeVersion: 2, position: pos, parameters: {
  conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
    conditions: [{ id: uuid(name + 'cond'), leftValue: `={{ ${expr} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
    combinator: 'and' }, options: {} } });
// Storage: your Excel workbook on OneDrive (Microsoft Excel 365 node, Graph API). Reads use your workbook;
// writes use Config.write_workbook_id (your workbook, or the test copy in dry runs). Tables are addressed by
// name; tab names are URL-encoded because "Target Companies" has a space.
const xl = (name, pos, parameters, extra = {}) => ({ name, type: 'n8n-nodes-base.microsoftExcel', typeVersion: 2.2, position: pos, parameters, ...extra });
const wbRL = which => ({ __rl: true, mode: 'id', value: `={{ ${CFG}.${which} }}` });
const sheetRL = key => ({ __rl: true, mode: 'id', value: `={{ encodeURIComponent(${CFG}.workbook.${key}.sheet) }}` });
const tableRL = key => ({ __rl: true, mode: 'id', value: `={{ ${CFG}.workbook.${key}.table }}` });
// Microsoft sometimes answers "Service unavailable" for a few seconds: reads and the Target Companies update
// try again (5 tries, 5 s apart, n8n's maximum). Appends do not, so a slow reply is never written twice.
const xlRetry = { retryOnFail: true, maxTries: 5, waitBetweenTries: 5000 };
const readTable = (name, key, pos) => xl(name, pos, { resource: 'table', operation: 'getRows', workbook: wbRL('excel_workbook_id'),
  worksheet: sheetRL(key), table: tableRL(key), returnAll: true, rawData: false, filters: {} }, { executeOnce: true, alwaysOutputData: true, ...xlRetry });
const appendTable = (name, key, pos, extra = {}) => xl(name, pos, { resource: 'table', operation: 'append', workbook: wbRL('write_workbook_id'),
  worksheet: sheetRL(key), table: tableRL(key), dataMode: 'autoMap', options: {} }, extra);
// Target Companies rows are updated in place, matched on Company (the agent sends each row in full).
// The range is TargetsTbl's own address (Targets Range), not the sheet's used range: drop-downs and
// formatting down to row 2000 would otherwise make the node read and rewrite every one of those rows.
// If Targets Range failed, the range is empty and the node falls back to the used range.
const updateTargets = (name, pos) => xl(name, pos, { resource: 'worksheet', operation: 'update', workbook: wbRL('write_workbook_id'),
  worksheet: sheetRL('targets'), useRange: true, range: "={{ String(($('Targets Range').first().json || {}).address || '').split('!').pop() }}",
  dataMode: 'autoMap', columnToMatchOn: 'Company', options: {} }, { onError: 'continueRegularOutput', ...xlRetry });
const headerAuth = { authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' };
const retry = (tries, wait) => ({ retryOnFail: true, maxTries: tries, waitBetweenTries: wait });
const http = (name, pos, p, extra = {}) => ({ name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: pos, parameters: p, onError: 'continueRegularOutput', ...extra });
const serper = (name, pos, bodyExpr) => http(name, pos, { method: 'POST', url: `={{ ${CFG}.endpoints.serper + '/search' }}`, ...headerAuth,
  sendBody: true, specifyBody: 'json', jsonBody: `={{ JSON.stringify(${bodyExpr}) }}`, options: { timeout: 25000 } }, retry(3, 5000));
const llm = (name, pos, slot, quick) => http(name, pos, { method: 'POST', url: `={{ ${CFG}.llm.providers.${slot}.base_url + '/chat/completions' }}`, ...headerAuth,
  sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.llm_request) }}',
  // B5: the draft step's Gemini node is the fallback: a short timeout and no retry, so a hang costs under a minute
  options: { timeout: quick ? `={{ (${CFG}.llm.fallback_timeout_s || 25) * 1000 }}` : 90000 } }, quick ? {} : retry(3, 5000));
// One LLM step: pick the slot (Config llm.<step> order) -> Gemini or Groq node -> check reply -> retry on the other slot once.
function llmStep(w, step, label, key, pos, from, to) {
  const [x, y] = pos, X = 220;
  const pick = `Pick Model (${label})`, route = `Use Groq? (${label})`, gem = `LLM: ${label} via Gemini`, groq = `LLM: ${label} via Groq`, check = `Check ${label} Reply`, again = `Try Other Model? (${label})`;
  const pace = `Pace (${label})`;
  w.add(codeNode(pick, 'llm_pick.js', [x, y], { __STEP__: step }));
  // score-v10: waits llm_wait_s (pacing to the free tier's tokens a minute, plus any back-off after a busy reply)
  w.add({ name: pace, type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [x + X / 2, y + 140], parameters: { amount: '={{ $json.llm_wait_s || 0 }}', unit: 'seconds' }, webhookId: uuid(pace + 'hook') });
  w.add(ifNode(route, "$json.llm_slot === 'groq'", [x + X, y]));
  w.add(llm(groq, [x + 2 * X, y - 90], 'groq'));
  w.add(llm(gem, [x + 2 * X, y + 90], 'gemini', step === 'draft'));
  w.add(codeNode(check, 'llm_check.js', [x + 3 * X, y], { __STEP__: step, __PICK_NODE__: pick, __KEY__: key }));
  w.add(ifNode(again, '$json.llm_retry === true', [x + 4 * X, y]));
  w.link(from, pick); w.link(pick, pace); w.link(pace, route); w.link(route, groq, 0); w.link(route, gem, 1);
  w.link(groq, check); w.link(gem, check); w.link(check, again); w.link(again, pick, 0); w.link(again, to, 1);
}
const wait = (name, pos) => ({ name, type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: pos, parameters: { amount: `={{ ${CFG}.caps.pause_seconds }}`, unit: 'seconds' }, webhookId: uuid(name + 'hook') });
const loop = (name, pos) => ({ name, type: 'n8n-nodes-base.splitInBatches', typeVersion: 3, position: pos, parameters: { batchSize: 1, options: {} } });

// =====================================================================
// DAILY WORKFLOW
// =====================================================================
function buildDaily() {
  const w = workflow('daily');
  const { add, link } = w;
  const X = 220, row = y => y;
  // triggers + reads
  add({ name: 'Daily Schedule', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 120], parameters: { rule: { interval: [{ triggerAtHour: 7, triggerAtMinute: 43 }] } } });
  add({ name: 'Manual Run (dry run)', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 320], parameters: {} });
  // the "Run agent now" link and the catch-up job: GET /webhook/job-agent-run?kind=button|catchup&token=...
  add({ name: 'Run Agent Link', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, -80], webhookId: uuid('run agent link'),
    parameters: { httpMethod: 'GET', path: 'job-agent-run', responseMode: 'responseNode', options: {} } });
  add(codeNode('Mode: Link', 'mode_link.js', [X, -80]));
  add(codeNode('Mode: Live', 'mode_live.js', [X, 120]));
  add(codeNode('Mode: Dry Run', 'mode_dry.js', [X, 320]));
  add(codeNode('Config', 'config.js', [2 * X, 220]));
  // run guard: token, no other run going, once a day for the schedule and the catch-up job
  add(http('n8n API: Running Runs', [3 * X, 20], { url: `={{ ${CFG}.endpoints.n8n_api + '/executions?status=running&limit=50&workflowId=' + $workflow.id }}`, ...headerAuth,
    options: { timeout: 15000 } }, { executeOnce: true, alwaysOutputData: true }));
  // control table (Dashboard, ControlTbl): read and written through Microsoft Graph with the Excel credential
  const graphAuth = { authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftExcelOAuth2Api' };
  const ctlBase = `${CFG}.endpoints.graph + '/me/drive/items/' + encodeURIComponent(${CFG}.excel_workbook_id) + '/workbook/'`;
  // 27 Nov 2026: the Runs table through Graph with a time limit (the Excel node has none: on 22 and 24 Nov a sleeping Mac left
  // it hanging 71 min to 3 h). Read Runs turns the values into rows; if it could not be read, the guard stops the run cleanly.
  add(http('Read Runs (Graph)', [4 * X - 110, 20], { url: `={{ ${ctlBase} + 'tables/' + ${CFG}.workbook.runs.table + '/range?$select=values' }}`, ...graphAuth,
    options: { timeout: `={{ ((${CFG}.run_guard || {}).runs_timeout_s || 60) * 1000 }}` } }, { executeOnce: true, alwaysOutputData: true, ...retry(3, 10000) }));
  add(codeNode('Read Runs', 'read_runs.js', [4 * X, 20], undefined, { executeOnce: true, alwaysOutputData: true }));
  add(http('Read Control', [4 * X, -140], { url: `={{ ${ctlBase} + 'tables/' + ${CFG}.workbook.control.table + '/range?$select=address,values' }}`, ...graphAuth,
    options: { timeout: 20000 } }, { executeOnce: true, alwaysOutputData: true, ...retry(5, 5000) }));
  add(codeNode('Run Guard', 'run_guard.js', [5 * X, 20]));
  add(ifNode('Write Control?', '!!$json.control_write', [6 * X, 20]));
  add(http('Write Control', [7 * X, -60], { method: 'PATCH', url: `={{ ${ctlBase} + "worksheets('" + encodeURIComponent($json.control_write.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.control_write.address + "')" }}`,
    ...graphAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.control_write.values }) }}', options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(5, 5000) }));
  add(codeNode('Control Done', 'control_done.js', [8 * X, 20]));
  add(ifNode('Paused Row?', '!!$json.paused_run_row', [9 * X, 20]));
  add(codeNode('Paused Run Row', 'out_paused_run.js', [10 * X, -60]));
  add(appendTable('Add Paused Run', 'runs', [11 * X, -60], { onError: 'continueRegularOutput' }));
  // 2 Dec 2026 (A1): a stopped run also appends a line to guard_log.txt (files_dir), read by the daily review
  add(codeNode('Stop Log', 'stop_log.js', [12 * X, -160]));
  add({ name: 'Write Stop Log', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [13 * X, -160], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: { append: true } } });
  const G = "$('Control Done').first().json";
  add(ifNode('Started by Link?', `${G}.via_link === true`, [12 * X, 20]));
  add({ name: 'Reply to Link', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [13 * X, -60],
    parameters: { respondWith: 'text', responseBody: `={{ ${G}.page }}`, options: { responseCode: `={{ ${G}.status }}`,
      responseHeaders: { entries: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }] } } } });
  add(ifNode('Go Ahead?', `${G}.go === true`, [14 * X, 20]));
  // Hunter credit pacing: the free account call (credits left, reset date) at the start of each live run
  add(ifNode('Live Run?', `!${CFG}.dry_run`, [15 * X, 20]));
  add(http('Hunter Account', [16 * X, -60], { method: 'GET', url: `={{ ${CFG}.endpoints.hunter + '/account' }}`, ...headerAuth, options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(2, 3000) }));
  // the Serper balance (free call): the Runs row gets serper_credits_left and the Dashboard warns under 300
  add(http('Serper Account', [16 * X + 110, -60], { method: 'GET', url: `={{ ${CFG}.endpoints.serper + '/account' }}`, ...headerAuth, options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(2, 3000) }));
  add(readTable('Read Target Companies', 'targets', [3 * X, 220]));
  add(readTable('Read Pipeline', 'pipeline', [4 * X, 220]));
  add(readTable('Read Outreach', 'outreach', [5 * X, 220]));
  add(readTable('Read Holds', 'holds', [6 * X, 220]));
  add(readTable('Read Suppression', 'suppression', [7 * X, 220]));
  add(codeNode('Intake', 'intake.js', [27 * X, 220]));
  add(ifNode('Any Pending?', '!$json.sentinel', [28 * X, 220]));
  add(loop('Loop Companies', [29 * X, 220]));
  link('Daily Schedule', 'Mode: Live'); link('Manual Run (dry run)', 'Mode: Dry Run');
  link('Run Agent Link', 'Mode: Link'); link('Mode: Link', 'Config');
  link('Mode: Live', 'Config'); link('Mode: Dry Run', 'Config');
  link('Config', 'n8n API: Running Runs'); link('n8n API: Running Runs', 'Read Runs (Graph)'); link('Read Runs (Graph)', 'Read Runs'); link('Read Runs', 'Read Control'); link('Read Control', 'Run Guard');
  link('Run Guard', 'Write Control?'); link('Write Control?', 'Write Control', 0); link('Write Control?', 'Control Done', 1); link('Write Control', 'Control Done');
  // 27 Nov 2026: the link is answered first, so a failed or slow "Add Paused Run" never leaves the Run link without its page
  link('Control Done', 'Started by Link?'); link('Started by Link?', 'Reply to Link', 0); link('Started by Link?', 'Paused Row?', 1); link('Reply to Link', 'Paused Row?');
  link('Paused Row?', 'Paused Run Row', 0); link('Paused Row?', 'Go Ahead?', 1); link('Paused Run Row', 'Add Paused Run'); link('Add Paused Run', 'Go Ahead?'); link('Add Paused Run', 'Stop Log'); link('Stop Log', 'Write Stop Log'); link('Go Ahead?', 'Live Run?', 0); link('Live Run?', 'Hunter Account', 0); link('Live Run?', 'Read Target Companies', 1);
  link('Hunter Account', 'Serper Account'); link('Serper Account', 'Read Target Companies'); link('Read Target Companies', 'Read Pipeline'); link('Read Pipeline', 'Read Outreach');
  link('Read Outreach', 'Read Holds'); link('Read Holds', 'Read Suppression');
  // daily board check (score-v12): every company's public job board, read through its free API, before discovery and Intake
  add(codeNode('Build Board Checks', 'board_check_build.js', [7 * X, 640]));
  add(http('Fetch Boards', [8 * X, 640], { url: "={{ $json.url || 'https://example.invalid' }}", sendHeaders: true,
    headerParameters: { parameters: [{ name: 'User-Agent', value: 'Mozilla/5.0 (job-search-agent)' }] },
    options: { response: { response: { responseFormat: 'text' } }, timeout: 20000, batching: { batch: { batchSize: `={{ ${CFG}.board_check.batch_size || 5 }}`, batchInterval: 200 } } } }, retry(2, 3000)));
  add(codeNode('Board Check', 'board_check.js', [9 * X, 640]));
  // B7: Pinpoint lists no posting date, so the board check remembers the postings it has seen (boards_seen.json in files_dir)
  add({ name: 'Read Board Seen', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [6 * X, 640], executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `={{ (${CFG}.sponsor_check.files_dir || '/nonexistent-agent-files').replace(/\\/+$/, '') + '/boards_seen.json' }}`, options: {} } });
  add(codeNode('Board Seen File', 'board_seen_file.js', [10 * X, 760]));
  // score-v29: today's browser run (browser_jobs.json, written before the run by tools/browser_reader.mjs)
  add({ name: 'Read Browser Jobs', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [6 * X, 520], executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `={{ (${CFG}.sponsor_check.files_dir || '/nonexistent-agent-files').replace(/\\/+$/, '') + '/browser_jobs.json' }}`, options: {} } });
  add(codeNode('Browser Jobs', 'browser_jobs.js', [6 * X, 400], {}, { executeOnce: true }));
  add({ name: 'Save Board Seen', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [11 * X, 760], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  // discovery (daily keyword search across job boards, through Google)
  add(codeNode('Build Discovery Searches', 'discovery_build.js', [7 * X, 460]));
  add(ifNode('Discovery On?', "!!$json.q", [7 * X, 460]));
  add(serper('Serper Discovery', [8 * X, 400], '{ q: $json.q, gl: $json.gl, num: $json.num, tbs: $json.tbs }'));
  add(codeNode('Collect Discovery Results', 'discovery_collect.js', [9 * X, 400]));
  add(ifNode('Any Results?', '$json.results.length > 0', [10 * X, 400]));
  add(codeNode('Build Discovery Prompt', 'discovery_prompt.js', [11 * X, 400]));
  llmStep(w, 'discover', 'Discover', 'postings', [12 * X, 400], 'Build Discovery Prompt', 'Discovered Postings');
  add(codeNode('Discovered Postings', 'discovery_postings.js', [17 * X, 400]));
  // 20 Nov 2026: the saved pick texts, read early so the daily picks can leave out a row with no job text (Pick Texts Known)
  add({ name: 'Read Pick Texts (start)', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [6 * X, 520], executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `={{ (${CFG}.sponsor_check.files_dir || '/nonexistent-agent-files').replace(/\\/+$/, '') + '/pick_texts.json' }}`, options: {} } });
  add(codeNode('Pick Texts Known', 'pick_texts_known.js', [7 * X, 520], undefined, { executeOnce: true, alwaysOutputData: true }));
  // 27 Nov 2026 (fix items 4 and 8): in the main line now. A pick candidate with no saved text has its posting read and is scored
  // again (Pick Rescore Rows, one row at a time through the Score step's model; Rescore Gates is Score & Gates' own code).
  add(codeNode('Pick Rescore Rows', 'pick_rescore_rows.js', [8 * X, 520]));
  add(loop('Loop Rescore', [9 * X, 520]));
  add(ifNode('Rescore This?', '$json.rescore === true', [10 * X, 600]));
  add(codeNode('Build Rescore Prompt', 'build_scoring_prompt.js', [11 * X, 680]));
  llmStep(w, 'score', 'Rescore', 'postings', [12 * X, 680], 'Build Rescore Prompt', 'Rescore Gates');
  add(codeNode('Rescore Gates', 'score_gates.js', [17 * X, 680]));
  add(codeNode('Rescore Done', 'pick_rescore_done.js', [10 * X, 440], undefined, { executeOnce: true, alwaysOutputData: true }));
  link('Read Suppression', 'Read Pick Texts (start)'); link('Read Pick Texts (start)', 'Pick Texts Known'); link('Pick Texts Known', 'Pick Rescore Rows');
  link('Pick Rescore Rows', 'Loop Rescore'); link('Loop Rescore', 'Rescore Done', 0); link('Loop Rescore', 'Rescore This?', 1);
  link('Rescore This?', 'Build Rescore Prompt', 0); link('Rescore This?', 'Loop Rescore', 1); link('Rescore Gates', 'Loop Rescore');
  link('Rescore Done', 'Read Browser Jobs'); link('Read Browser Jobs', 'Browser Jobs'); link('Browser Jobs', 'Read Board Seen'); link('Read Board Seen', 'Build Board Checks'); link('Build Board Checks', 'Fetch Boards'); link('Fetch Boards', 'Board Check');
  link('Board Check', 'Board Seen File'); link('Board Seen File', 'Save Board Seen');
  // Batch C (score-v21): more job sources, after the board check and before discovery. Apify's usage (free calls) and the
  // counters (sources_state.json) decide what runs; alert emails (Outlook, every folder), Apify LinkedIn and Indeed, JSearch,
  // LinkedIn's public search and job pages (logged out), Apify details for the rest. Sources Done hands the roles to Intake.
  const SX = 1000, apifyAuth = { ...headerAuth };
  const full = { response: { response: { fullResponse: true, neverError: true } } };
  add(http('Apify Usage', [7 * X, SX], { url: `={{ ${CFG}.endpoints.apify + '/users/me/usage/monthly' }}`, ...apifyAuth, options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(2, 3000) }));
  add(http('Apify Run List', [8 * X, SX], { url: `={{ ${CFG}.endpoints.apify + '/actor-runs?desc=1&limit=500' }}`, ...apifyAuth, options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(2, 3000) }));
  add({ name: 'Read Sources State', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [9 * X, SX], executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `={{ (${CFG}.sponsor_check.files_dir || '/nonexistent-agent-files').replace(/\\/+$/, '') + '/sources_state.json' }}`, options: {} } });
  add(codeNode('Plan Sources', 'sources_plan.js', [10 * X, SX]));
  add(ifNode('Any Alert Mail?', '!!$json.url', [11 * X, SX]));
  add(http('Read Alert Mail', [12 * X, SX - 80], { url: '={{ $json.url }}', authentication: 'genericCredentialType', genericAuthType: 'oAuth2Api',
    sendHeaders: true, headerParameters: { parameters: [{ name: 'Prefer', value: 'outlook.body-content-type="html"' }] },
    // 19 Nov 2026: the Bayt read got Outlook's "MailboxConcurrency" limit: the searches now go one at a time, 1.5 s apart
    options: { timeout: 30000, ...full, batching: { batch: { batchSize: 1, batchInterval: 1500 } } } }, retry(3, 5000)));
  add(codeNode('Apify Requests', 'sources_requests.js', [13 * X, SX], { __KIND__: 'apify' }));
  add(ifNode('Any Apify Run?', '!!$json.url', [14 * X, SX]));
  add(http('Run Apify', [15 * X, SX - 80], { method: 'POST', url: '={{ $json.url }}', ...apifyAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.input) }}',
    options: { timeout: 320000, batching: { batch: { batchSize: 2, batchInterval: 1000 } }, ...full } }));
  add(codeNode('JSearch Requests', 'sources_requests.js', [16 * X, SX], { __KIND__: 'jsearch' }));
  add(ifNode('Any JSearch?', '!!$json.url', [17 * X, SX]));
  add(http('JSearch', [18 * X, SX - 80], { url: '={{ $json.url }}', ...headerAuth, sendHeaders: true,
    headerParameters: { parameters: [{ name: 'X-RapidAPI-Host', value: 'jsearch.p.rapidapi.com' }] }, options: { timeout: 30000, ...full } }));
  add(codeNode('Source Postings', 'sources_postings.js', [19 * X, SX]));
  add(codeNode('LinkedIn Pages', 'sources_linkedin.js', [20 * X, SX]));
  add(codeNode('Sources Done', 'sources_done.js', [21 * X, SX]));
  // score-v22: after Intake, Apify's details actor reads only the roles chosen for scoring that still have no text; then the
  // state file (counters, emails used, roles waiting) is saved
  add(codeNode('Role Details', 'role_details.js', [27 * X, 40]));
  add(ifNode('Any Role Details?', '!!$json.url', [27 * X + 110, 40]));
  add(http('Apify Details', [27 * X + 220, -40], { method: 'POST', url: '={{ $json.url }}', ...apifyAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.input) }}',
    options: { timeout: 320000, ...full } }, { executeOnce: true }));
  add(codeNode('Role Details Done', 'role_details_done.js', [27 * X + 330, 40]));
  add(codeNode('Sources State File', 'sources_state_file.js', [28 * X, -120]));
  add({ name: 'Save Sources State', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [29 * X, -120], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  link('Board Check', 'Apify Usage'); link('Apify Usage', 'Apify Run List'); link('Apify Run List', 'Read Sources State'); link('Read Sources State', 'Plan Sources');
  link('Plan Sources', 'Any Alert Mail?'); link('Any Alert Mail?', 'Read Alert Mail', 0); link('Any Alert Mail?', 'Apify Requests', 1); link('Read Alert Mail', 'Apify Requests');
  link('Apify Requests', 'Any Apify Run?'); link('Any Apify Run?', 'Run Apify', 0); link('Any Apify Run?', 'JSearch Requests', 1); link('Run Apify', 'JSearch Requests');
  link('JSearch Requests', 'Any JSearch?'); link('Any JSearch?', 'JSearch', 0); link('Any JSearch?', 'Source Postings', 1); link('JSearch', 'Source Postings');
  link('Source Postings', 'LinkedIn Pages'); link('LinkedIn Pages', 'Sources Done');
  link('Sources Done', 'Build Discovery Searches'); link('Build Discovery Searches', 'Discovery On?');
  link('Discovery On?', 'Serper Discovery', 0); link('Discovery On?', 'Sponsor Check On?', 1);
  link('Serper Discovery', 'Collect Discovery Results'); link('Collect Discovery Results', 'Any Results?');
  link('Any Results?', 'Build Discovery Prompt', 0); link('Any Results?', 'Sponsor Check On?', 1);
  link('Discovered Postings', 'Sponsor Check On?'); link('Intake', 'Role Details'); link('Role Details', 'Any Role Details?');
  link('Any Role Details?', 'Apify Details', 0); link('Any Role Details?', 'Role Details Done', 1); link('Apify Details', 'Role Details Done');
  link('Role Details Done', 'Any Pending?'); link('Role Details Done', 'Sources State File'); link('Sources State File', 'Save Sources State');
  link('Any Pending?', 'Loop Companies', 0);
  // UK sponsor check (sponsor-v1): the GOV.UK register (downloaded every run; the last good copy kept in files_dir), your
  // shortlist and Companies House, before Intake. Files are saved on a side branch (Save Sponsor File).
  const SY = 820;
  add(ifNode('Sponsor Check On?', `${CFG}.sponsor_check.enabled === true`, [18 * X, SY]));
  add(http('Sponsor Register Info', [19 * X, SY - 80], { url: `={{ ${CFG}.endpoints.sponsor_register }}`, sendHeaders: true,
    headerParameters: { parameters: [{ name: 'User-Agent', value: 'job-search-agent (n8n; personal use)' }] }, options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(2, 3000) }));
  add(http('Download Register', [20 * X, SY - 160], { url: "={{ ((($json.details || {}).attachments) || []).map(a => a.url).find(u => /\\.csv$/i.test(String(u))) || 'https://example.invalid/none.csv' }}",
    sendHeaders: true, headerParameters: { parameters: [{ name: 'User-Agent', value: 'job-search-agent (n8n; personal use)' }] },
    options: { response: { response: { responseFormat: 'file' } }, timeout: 120000 } }, { executeOnce: true, alwaysOutputData: true, ...retry(2, 5000) }));
  add({ name: 'Read Sponsor Files', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [20 * X, SY], executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `={{ (${CFG}.sponsor_check.files_dir || '/nonexistent-sponsor-files').replace(/\\/+$/, '') + '/sponsor_*' }}`, options: {} } });
  add({ name: 'Merge Sponsor Files', type: 'n8n-nodes-base.merge', typeVersion: 3, position: [21 * X, SY - 80], parameters: {} });
  add(codeNode('Register File', 'sponsor_register_file.js', [22 * X, SY - 240]));
  add(codeNode('Sponsor Match', 'sponsor_match.js', [22 * X, SY - 80]));
  add(ifNode('Ask Companies House?', '($json.ch_requests || []).length > 0', [23 * X, SY - 80]));
  const chAuth = { authentication: 'genericCredentialType', genericAuthType: 'httpBasicAuth' };
  const chPace = { batching: { batch: { batchSize: 1, batchInterval: `={{ ${CFG}.sponsor_check.companies_house.pace_ms || 600 }}` } } };
  add(codeNode('Build CH Searches', 'sponsor_ch_build.js', [24 * X, SY - 160]));
  add(http('CH Search', [25 * X, SY - 160], { url: '={{ $json.url }}', ...chAuth, options: { timeout: 15000, ...chPace } }, retry(2, 3000)));
  add(codeNode('CH Pick', 'sponsor_ch_pick.js', [26 * X, SY - 160]));
  add(http('CH Profile', [27 * X, SY - 160], { url: "={{ $json.url || 'https://example.invalid/none' }}", ...chAuth, options: { timeout: 15000, ...chPace } }, retry(2, 3000)));
  add(codeNode('Sponsor Finish', 'sponsor_finish.js', [28 * X, SY - 80]));
  add(ifNode('Save Sponsor File?', '!!$json.path', [29 * X, SY - 240]));
  add({ name: 'Save Sponsor File', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [30 * X, SY - 240], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  // score-v42: the Netherlands IND register (NL Register Fetch, the saved copy, NL Sponsor) between the UK check and Intake
  add(http('NL Register Fetch', [29 * X, SY + 80], { url: `={{ ${CFG}.nl_sponsor.enabled ? ${CFG}.endpoints.nl_register : 'https://example.invalid/none' }}`, sendHeaders: true,
    headerParameters: { parameters: [{ name: 'User-Agent', value: 'job-search-agent (n8n; personal use)' }] },
    options: { response: { response: { responseFormat: 'text' } }, timeout: 30000 } }, { executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', ...retry(2, 5000) }));
  add({ name: 'Read NL Files', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [30 * X, SY + 80], executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `={{ (${CFG}.sponsor_check.files_dir || '/nonexistent-sponsor-files').replace(/\\/+$/, '') + '/nl_register*' }}`, options: {} } });
  add(codeNode('NL Sponsor', 'nl_sponsor.js', [31 * X, SY + 80]));
  add(ifNode('Save NL File?', '!!$json.path', [32 * X, SY + 160]));
  add({ name: 'Save NL File', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [33 * X, SY + 160], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  link('NL Register Fetch', 'Read NL Files'); link('Read NL Files', 'NL Sponsor'); link('NL Sponsor', 'Save NL File?'); link('Save NL File?', 'Save NL File', 0); link('NL Sponsor', 'Intake');
  link('Sponsor Check On?', 'Sponsor Register Info', 0); link('Sponsor Check On?', 'NL Register Fetch', 1);
  link('Sponsor Register Info', 'Download Register'); link('Sponsor Register Info', 'Read Sponsor Files');
  link('Download Register', 'Merge Sponsor Files', 0, 0); link('Read Sponsor Files', 'Merge Sponsor Files', 0, 1);
  link('Merge Sponsor Files', 'Register File'); link('Merge Sponsor Files', 'Sponsor Match');
  link('Register File', 'Save Sponsor File?'); link('Save Sponsor File?', 'Save Sponsor File', 0);
  link('Sponsor Match', 'Ask Companies House?'); link('Ask Companies House?', 'Build CH Searches', 0); link('Ask Companies House?', 'Sponsor Finish', 1);
  link('Build CH Searches', 'CH Search'); link('CH Search', 'CH Pick'); link('CH Pick', 'CH Profile'); link('CH Profile', 'Sponsor Finish');
  link('Sponsor Finish', 'Save Sponsor File?'); link('Sponsor Finish', 'NL Register Fetch');

  // per company: find roles
  const Y1 = 560;
  add(codeNode('Build Job Requests', 'build_job_requests.js', [0, Y1]));
  add(http('Fetch ATS Jobs', [X, Y1], { url: "={{ $json.url || 'https://example.invalid' }}", sendHeaders: true,
    headerParameters: { parameters: [{ name: 'User-Agent', value: 'Mozilla/5.0 (job-search-agent)' }] },
    options: { response: { response: { responseFormat: 'text' } }, timeout: 20000 } }, retry(2, 3000)));
  add(codeNode('Parse Jobs', 'parse_jobs.js', [2 * X, Y1]));
  add(ifNode('Need Google Search?', '$json.need_serper === true', [3 * X, Y1]));
  add(codeNode('Build Job Searches', 'build_job_searches.js', [4 * X, Y1 - 120]));
  add(serper('Serper Job Search', [5 * X, Y1 - 120], '$json.body'));
  add(codeNode('Parse Search Jobs', 'parse_serper_jobs.js', [6 * X, Y1 - 120]));
  add(codeNode('Filter Postings', 'filter_postings.js', [11 * X, Y1]));
  add(ifNode('Has Fresh Role?', '$json.has_roles === true', [12 * X, Y1]));
  // auto-fill: one Google search for an empty Domain / Careers Page (companies Intake picked), else straight on
  add(codeNode('Auto-fill Check', 'autofill_check.js', [1 * X, Y1 - 300]));
  add(ifNode('Auto-fill?', "!!$json.autofill_q", [2 * X, Y1 - 300]));
  add(serper('Serper Auto-fill', [3 * X, Y1 - 360], '{ q: $json.autofill_q, gl: $json.autofill_gl, num: 10 }'));
  add(codeNode('Auto-fill Results', 'autofill_results.js', [4 * X, Y1 - 300]));
  link('Loop Companies', 'Auto-fill Check', 1); link('Auto-fill Check', 'Auto-fill?');
  link('Auto-fill?', 'Serper Auto-fill', 0); link('Auto-fill?', 'Auto-fill Results', 1);
  link('Serper Auto-fill', 'Auto-fill Results'); link('Auto-fill Results', 'Build Job Requests');
  link('Build Job Requests', 'Fetch ATS Jobs'); link('Fetch ATS Jobs', 'Parse Jobs'); link('Parse Jobs', 'Need Google Search?');
  add(codeNode('Build Detail Requests', 'build_detail_requests.js', [7 * X, Y1 + 140]));
  add(ifNode('Any Details?', '$json.idx >= 0', [8 * X, Y1 + 140]));
  add(http('Fetch Job Details', [9 * X, Y1 + 80], { url: '={{ $json.url }}', sendHeaders: true,
    headerParameters: { parameters: [{ name: 'User-Agent', value: 'job-search-agent (n8n; personal use)' }] },
    options: { response: { response: { responseFormat: 'text' } }, timeout: 20000 } }, retry(2, 3000)));
  add(codeNode('Merge Details', 'merge_details.js', [10 * X, Y1 + 140]));
  link('Need Google Search?', 'Build Job Searches', 0); link('Need Google Search?', 'Build Detail Requests', 1);
  link('Build Detail Requests', 'Any Details?'); link('Any Details?', 'Fetch Job Details', 0); link('Any Details?', 'Merge Details', 1);
  link('Fetch Job Details', 'Merge Details'); link('Merge Details', 'Filter Postings');
  link('Build Job Searches', 'Serper Job Search'); link('Serper Job Search', 'Parse Search Jobs'); link('Parse Search Jobs', 'Build Detail Requests');
  link('Filter Postings', 'Has Fresh Role?');

  // per company: contacts + scoring + gates
  const Y2 = 900;
  add(ifNode('Has Hiring Contact?', '($json.hiring_contacts || []).length + ($json.posting_handles || []).length + ($json.posting_names || []).length > 0', [0, Y2 - 300]));
  add(codeNode('Build Hiring Search', 'build_hiring_search.js', [X, Y2 - 300]));
  add(serper('Serper Hiring Search', [2 * X, Y2 - 300], '{ q: $json.search.q, gl: $json.search.gl, num: $json.search.num }'));
  add(codeNode('Collect Hiring Results', 'collect_results.js', [3 * X, Y2 - 300], { __BUILD_NODE__: 'Build Hiring Search' }));
  add(ifNode('Need Ladder Search?', '$json.need_next === true', [4 * X, Y2 - 300]));
  add(codeNode('Build Contact Search 1', 'build_contact_search.js', [0, Y2], { __GROUP_INDEX__: '0' }));
  add(serper('Serper People Search 1', [X, Y2], '{ q: $json.search.q, gl: $json.search.gl, num: $json.search.num }'));
  add(codeNode('Collect Results 1', 'collect_results.js', [2 * X, Y2], { __BUILD_NODE__: 'Build Contact Search 1' }));
  add(ifNode('Try Next Rung?', '$json.need_next === true', [3 * X, Y2]));
  add(codeNode('Build Contact Search 2', 'build_contact_search.js', [4 * X, Y2 - 140], { __GROUP_INDEX__: '1' }));
  add(serper('Serper People Search 2', [5 * X, Y2 - 140], '{ q: $json.search.q, gl: $json.search.gl, num: $json.search.num }'));
  add(codeNode('Collect Results 2', 'collect_results.js', [6 * X, Y2 - 140], { __BUILD_NODE__: 'Build Contact Search 2' }));
  add(codeNode('Build Scoring Prompt', 'build_scoring_prompt.js', [7 * X, Y2]));
  add(codeNode('Score & Gates', 'score_gates.js', [13 * X, Y2]));
  add(codeNode('Finish Company', 'finish_company.js', [14 * X, Y1]));
  add(wait('Pause (companies)', [15 * X, Y1]));
  // score-v22: role-first companies: the job posters only before scoring; after it, one capped Google search for a Tier A role
  // with no contact, picked by code
  add(ifNode('Role First?', '$json.role_first === true', [0, Y2 - 460]));
  add(codeNode('Role-first Posters', 'rf_posters.js', [X, Y2 - 460]));
  add(ifNode('Role-first Contact?', '$json.rf_need_search === true', [13 * X + 110, Y2 + 160]));
  add(codeNode('RF Contact Search Build', 'rf_contact_build.js', [13 * X + 220, Y2 + 260]));
  add(ifNode('RF Search?', '!!$json.rf_search', [13 * X + 330, Y2 + 260]));
  add(serper('Serper RF Contact Search', [13 * X + 440, Y2 + 200], '{ q: $json.rf_search.q, gl: $json.rf_search.gl, num: $json.rf_search.num }'));
  add(codeNode('RF Contact Pick', 'rf_contact_pick.js', [13 * X + 550, Y2 + 260]));
  link('Has Fresh Role?', 'Role First?', 0); link('Has Fresh Role?', 'Finish Company', 1);
  link('Role First?', 'Role-first Posters', 0); link('Role First?', 'Has Hiring Contact?', 1); link('Role-first Posters', 'Build Scoring Prompt');
  link('Role-first Contact?', 'RF Contact Search Build', 0); link('Role-first Contact?', 'Finish Company', 1);
  link('RF Contact Search Build', 'RF Search?'); link('RF Search?', 'Serper RF Contact Search', 0); link('RF Search?', 'RF Contact Pick', 1);
  link('Serper RF Contact Search', 'RF Contact Pick'); link('RF Contact Pick', 'Finish Company');
  link('Has Hiring Contact?', 'Build Hiring Search', 0); link('Has Hiring Contact?', 'Build Contact Search 1', 1);
  link('Build Hiring Search', 'Serper Hiring Search'); link('Serper Hiring Search', 'Collect Hiring Results'); link('Collect Hiring Results', 'Need Ladder Search?');
  link('Need Ladder Search?', 'Build Contact Search 1', 0); link('Need Ladder Search?', 'Build Scoring Prompt', 1);
  link('Build Contact Search 1', 'Serper People Search 1'); link('Serper People Search 1', 'Collect Results 1'); link('Collect Results 1', 'Try Next Rung?');
  link('Try Next Rung?', 'Build Contact Search 2', 0); link('Try Next Rung?', 'Build Scoring Prompt', 1);
  link('Build Contact Search 2', 'Serper People Search 2'); link('Serper People Search 2', 'Collect Results 2'); link('Collect Results 2', 'Build Scoring Prompt');
  llmStep(w, 'score', 'Score', 'postings', [8 * X, Y2], 'Build Scoring Prompt', 'Score & Gates');
  link('Score & Gates', 'Role-first Contact?');
  link('Finish Company', 'Pause (companies)'); link('Pause (companies)', 'Loop Companies');

  // after the company loop: prioritise, then per contact
  const Y3 = 1300;
  add(codeNode('Collect Company Results', 'collect_company_results.js', [13 * X, 220]));
  add(codeNode('Prioritise', 'prioritise.js', [24 * X, 220]));
  add(ifNode('Any Candidates?', '!$json.sentinel', [25 * X, 220]));
  add(loop('Loop Contacts', [26 * X, 220]));
  link('Loop Companies', 'Collect Company Results', 0);
  add(codeNode('Pick Domain Searches', 'hunter_pick.js', [14 * X, 420]));
  add(ifNode('Any Domain Searches?', '!$json.skip', [15 * X, 420]));
  add(http('Hunter Email Count', [16 * X, 360], { method: 'GET', ...headerAuth, options: { timeout: 25000 },
    url: `={{ ${CFG}.endpoints.hunter + '/email-count?' + $json.query }}` }));
  add(codeNode('Check Email Count', 'hunter_after_count.js', [17 * X, 360]));
  add(ifNode('Need Domain Search?', '!$json.skip', [18 * X, 360]));
  add(http('Hunter Domain Search', [19 * X, 300], { method: 'GET', ...headerAuth, options: { timeout: 25000 },
    url: `={{ ${CFG}.endpoints.hunter + '/domain-search?' + $json.query + '&type=personal&limit=' + (${CFG}.hunter_domain_search.limit || 2) + '&department=' + encodeURIComponent($json.departments) }}` }));
  add(codeNode('Hunter People', 'hunter_people.js', [20 * X, 300]));
  add(ifNode('Any People?', '!$json.skip', [21 * X, 300]));
  add(serper('Serper Verify People', [22 * X, 240], '{ q: $json.q, num: 10 }'));
  add(codeNode('Use Hunter Contacts', 'hunter_use.js', [23 * X, 240]));
  link('Collect Company Results', 'Pick Domain Searches'); link('Pick Domain Searches', 'Any Domain Searches?');
  link('Any Domain Searches?', 'Hunter Email Count', 0); link('Any Domain Searches?', 'Prioritise', 1);
  link('Hunter Email Count', 'Check Email Count'); link('Check Email Count', 'Need Domain Search?');
  link('Need Domain Search?', 'Hunter Domain Search', 0); link('Need Domain Search?', 'Prioritise', 1);
  link('Hunter Domain Search', 'Hunter People'); link('Hunter People', 'Any People?');
  link('Any People?', 'Serper Verify People', 0); link('Any People?', 'Prioritise', 1);
  link('Serper Verify People', 'Use Hunter Contacts'); link('Use Hunter Contacts', 'Prioritise'); link('Prioritise', 'Any Candidates?'); link('Any Candidates?', 'Loop Contacts', 0);

  add(ifNode('Use Hunter?', '$json.hunter === true', [0, Y3]));
  add(http('Find Email (Hunter)', [X, Y3 - 120], { method: 'GET', ...headerAuth, options: { timeout: 25000 },
    url: `={{ ${CFG}.endpoints.hunter + '/email-finder?' + ($json.domain ? 'domain=' + encodeURIComponent($json.domain) + '&first_name=' + encodeURIComponent($json.first_name) + '&last_name=' + encodeURIComponent($json.last_name) : 'linkedin_handle=' + encodeURIComponent($json.linkedin_handle)) }}` }));
  add(ifNode('Enrich?', `${CFG}.caps.hunter_enrich && (!!($json.data && $json.data.email) || (${CFG}.caps.hunter_enrich_without_email && !!$('Loop Contacts').first().json.linkedin_handle))`, [2 * X, Y3 - 120]));
  add(http('Enrich Person (Hunter)', [3 * X, Y3 - 220], { method: 'GET', ...headerAuth, options: { timeout: 25000 },
    url: `={{ ${CFG}.endpoints.hunter + '/people/find?' + ($json.data && $json.data.email ? 'email=' + encodeURIComponent($json.data.email) : 'linkedin_handle=' + encodeURIComponent($('Loop Contacts').first().json.linkedin_handle)) }}` }));
  add(codeNode('Skip Enrich', 'skip_enrich.js', [3 * X, Y3 - 40]));
  add(codeNode('Merge Contact', 'merge_contact.js', [4 * X, Y3 - 120]));
  add(codeNode('Send Readiness', 'send_readiness.js', [5 * X, Y3]));
  add(ifNode('Ready to Draft?', '$json.ready === true', [6 * X, Y3]));
  add(codeNode('Build Draft Prompt', 'build_draft_prompt.js', [7 * X, Y3 - 120]));
  add(codeNode('Check Drafts', 'parse_draft.js', [13 * X, Y3 - 120]));
  add(codeNode('Row Done', 'row_done.js', [14 * X, Y3]));
  add(wait('Pause (contacts)', [15 * X, Y3]));
  link('Loop Contacts', 'Use Hunter?', 1);
  link('Use Hunter?', 'Find Email (Hunter)', 0); link('Use Hunter?', 'Send Readiness', 1);
  link('Find Email (Hunter)', 'Enrich?'); link('Enrich?', 'Enrich Person (Hunter)', 0); link('Enrich?', 'Skip Enrich', 1);
  link('Enrich Person (Hunter)', 'Merge Contact'); link('Skip Enrich', 'Merge Contact'); link('Merge Contact', 'Send Readiness');
  link('Send Readiness', 'Ready to Draft?'); link('Ready to Draft?', 'Build Draft Prompt', 0); link('Ready to Draft?', 'Row Done', 1);
  llmStep(w, 'draft', 'Draft', 'linkedin_note', [8 * X, Y3 - 120], 'Build Draft Prompt', 'Check Drafts');
  link('Check Drafts', 'Row Done');
  link('Row Done', 'Pause (contacts)'); link('Pause (contacts)', 'Loop Contacts');

  // outputs: one Code node per table, then the Excel write (top to bottom = the order they run)
  add(codeNode('Build Run Output', 'build_run_output.js', [18 * X, 220]));
  const outs = [['Pipeline Rows', 'out_pipeline.js', 'Add to Pipeline', 'pipeline'], ['Outreach Rows', 'out_outreach.js', 'Add to Outreach', 'outreach'],
    ['Target Updates', 'out_targets_update.js', 'Update Target Companies', null], ['New Targets', 'out_targets_new.js', 'Add to Target Companies', 'targets'],
    ['Hold Rows', 'out_holds.js', 'Add to Holds', 'holds'], ['Run Row', 'out_run.js', 'Add to Runs', 'runs']];
  outs.forEach(([rowsNode, file, writeNode, key], i) => {
    const y = -100 + i * 150;
    add(codeNode(rowsNode, file, [28 * X, y]));
    add(key ? appendTable(writeNode, key, [29 * X, y], ['targets', 'runs'].includes(key) ? { onError: 'continueRegularOutput' } : {}) : updateTargets(writeNode, [29 * X, y]));
    if (key) link('Build Run Output', rowsNode);
    else link('Targets Range', rowsNode);   // the table's address first, then the rows to update
    link(rowsNode, writeNode);
  });
  add(http('Targets Range', [27 * X, -100 + 2 * 150], { url: `={{ ${CFG}.endpoints.graph + '/me/drive/items/' + encodeURIComponent(${CFG}.write_workbook_id) + '/workbook/tables/' + ${CFG}.workbook.targets.table + '/range?$select=address' }}`,
    authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftExcelOAuth2Api', options: { timeout: 20000 } }, { executeOnce: true, alwaysOutputData: true, ...retry(5, 5000) }));
  link('Build Run Output', 'Targets Range');
  // Expired (score-v12): Shortlisted rows no longer on their board. Pipeline holds formulas, so the Status and Notes cells
  // are written one by one through Graph, on the table's own range read just before
  const plBase = `${CFG}.endpoints.graph + '/me/drive/items/' + encodeURIComponent(${CFG}.write_workbook_id) + '/workbook/'`;
  const gAuth = { authentication: 'predefinedCredentialType', nodeCredentialType: 'microsoftExcelOAuth2Api' };
  add(codeNode('Expired Rows', 'out_expired.js', [28 * X, -250]));
  add(http('Pipeline Range', [29 * X, -250], { url: `={{ ${plBase} + 'tables/' + ${CFG}.workbook.pipeline.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, ...retry(5, 5000) }));
  add(codeNode('Expired Updates', 'expired_updates.js', [30 * X, -250]));
  add(http('Mark Expired', [31 * X, -250], { method: 'PATCH', url: `={{ ${plBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')" }}`,
    // 19 Nov 2026: three cell writes got Graph 503 "Service unavailable" on run 644 after 3 tries: writes are now paced (one every 0.5 s) with 5 tries 5 s apart (n8n caps both)
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.values }) }}', options: { timeout: 20000, batching: { batch: { batchSize: 1, batchInterval: 500 } } } }, retry(5, 5000)));
  // Batch E: the daily picks for the pack task (picks_<date>.json in files_dir, live runs only)
  // 18 Nov 2026: each pick's job text is kept in pick_texts.json, so a pick carried over from an earlier run keeps it
  add({ name: 'Read Pick Texts', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [27 * X + 200, -480], executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput',
    parameters: { operation: 'read', fileSelector: `={{ (${CFG}.sponsor_check.files_dir || '/nonexistent-agent-files').replace(/\\/+$/, '') + '/pick_texts.json' }}`, options: {} } });
  add(codeNode('Picks File', 'picks_file.js', [28 * X, -400]));
  add({ name: 'Save Picks', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [29 * X, -400], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  link('Build Run Output', 'Read Pick Texts'); link('Read Pick Texts', 'Picks File'); link('Picks File', 'Save Picks');
  link('Build Run Output', 'Expired Rows'); link('Expired Rows', 'Pipeline Range'); link('Pipeline Range', 'Expired Updates'); link('Expired Updates', 'Mark Expired');
  // Batch E3: inbox tracking and the Outreach sync, the last branch after Build Run Output (so it reads the tables after this
  // run's other writes, and the Target Companies update cannot undo a park). Outlook is read only.
  const IY = 800, oAuth = { authentication: 'genericCredentialType', genericAuthType: 'oAuth2Api' };
  add(codeNode('Inbox Start', 'inbox_start.js', [28 * X, IY]));
  add(http('Inbox List', [29 * X, IY], { url: '={{ $json.url }}', ...oAuth, options: { timeout: 30000 } }, { executeOnce: true, ...retry(2, 5000) }));
  ['Pipeline', 'Outreach', 'Targets'].forEach((t, i) => add(http('Inbox ' + t, [(30 + i) * X, IY], { url: `={{ ${plBase} + 'tables/' + ${CFG}.workbook.${t.toLowerCase()}.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, ...retry(3, 5000) })));
  add(codeNode('Inbox Candidates', 'inbox_candidates.js', [33 * X, IY]));
  add(ifNode('Any Inbox Mail?', '!!$json.url', [34 * X, IY]));
  add(http('Inbox Mail', [35 * X, IY - 80], { url: '={{ $json.url }}', ...oAuth, options: { timeout: 30000, batching: { batch: { batchSize: 1, batchInterval: 500 } } } }, { onError: 'continueRegularOutput', ...retry(3, 5000) }));   // one at a time (MailboxConcurrency)
  add(codeNode('Inbox Match', 'inbox_match.js', [36 * X, IY], undefined, { executeOnce: true }));
  add(codeNode('Inbox Writes', 'inbox_writes.js', [37 * X, IY - 80]));
  add(http('Write Inbox Cells', [38 * X, IY - 80], { method: 'PATCH', url: `={{ ${plBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')" }}`,
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.values }) }}', options: { timeout: 20000 } }, retry(3, 5000)));
  add(codeNode('Inbox File', 'inbox_file.js', [37 * X, IY + 80]));
  add({ name: 'Save Inbox File', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [38 * X, IY + 80], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  link('Build Run Output', 'Inbox Start'); link('Inbox Start', 'Inbox List'); link('Inbox List', 'Inbox Pipeline'); link('Inbox Pipeline', 'Inbox Outreach');
  link('Inbox Outreach', 'Inbox Targets'); link('Inbox Targets', 'Inbox Candidates'); link('Inbox Candidates', 'Any Inbox Mail?');
  link('Any Inbox Mail?', 'Inbox Mail', 0); link('Any Inbox Mail?', 'Inbox Match', 1); link('Inbox Mail', 'Inbox Match');
  link('Inbox Match', 'Inbox Writes'); link('Inbox Writes', 'Write Inbox Cells'); link('Inbox Match', 'Inbox File'); link('Inbox File', 'Save Inbox File');
  // Batch E4: Outlook drafts (never sent), after the inbox branch: reads Outreach, creates drafts, marks the rows
  const DY = 1000;
  add(codeNode('Outlook Drafts Start', 'odraft_start.js', [28 * X, DY]));
  add(http('Drafts Outreach', [29 * X, DY], { url: `={{ ${plBase} + 'tables/' + ${CFG}.workbook.outreach.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, ...retry(3, 5000) }));
  add(http('Drafts Pipeline', [29 * X + 110, DY], { url: `={{ ${plBase} + 'tables/' + ${CFG}.workbook.pipeline.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, ...retry(3, 5000) }));
  add(codeNode('Outlook Draft Rows', 'odraft_rows.js', [30 * X, DY], undefined, { executeOnce: true }));
  add(codeNode('Outlook Draft Items', 'odraft_items.js', [31 * X, DY - 80]));
  add(http('Create Outlook Draft', [32 * X, DY - 80], { method: 'POST', url: '={{ $json.url }}', ...oAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.request) }}',
    options: { timeout: 30000 } }));   // no retry: a retry could make a second draft
  add(codeNode('Outlook Drafts Done', 'odraft_done.js', [33 * X, DY - 80]));
  add(http('Mark In Drafts', [34 * X, DY - 80], { method: 'PATCH', url: `={{ ${plBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')" }}`,
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.values }) }}', options: { timeout: 20000 } }, retry(3, 5000)));
  add(codeNode('Drafts File', 'odraft_file.js', [31 * X, DY + 80]));
  add({ name: 'Save Drafts File', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [32 * X, DY + 80], onError: 'continueRegularOutput',
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  link('Build Run Output', 'Outlook Drafts Start'); link('Outlook Drafts Start', 'Drafts Outreach'); link('Drafts Outreach', 'Drafts Pipeline'); link('Drafts Pipeline', 'Outlook Draft Rows');
  link('Outlook Draft Rows', 'Outlook Draft Items'); link('Outlook Draft Items', 'Create Outlook Draft'); link('Create Outlook Draft', 'Outlook Drafts Done'); link('Outlook Drafts Done', 'Mark In Drafts');
  link('Outlook Draft Rows', 'Drafts File'); link('Drafts File', 'Save Drafts File');
  // Batch E5: the morning summary email, the last branch after Build Run Output (after the inbox and drafts), and the failure
  // email when the run fails (On Error: this workflow is its own error workflow, set by private/configure_workflow.mjs)
  const MY = 1200;
  add({ name: 'On Error', type: 'n8n-nodes-base.errorTrigger', typeVersion: 1, position: [27 * X, MY + 160], parameters: {} });
  add(codeNode('Summary Build', 'summary_build.js', [28 * X, MY]));
  add(codeNode('Failure Config', 'config.js', [27 * X + 110, MY + 160]));   // the same Config (private values filled by configure_workflow.mjs)
  add(http('Mailbox Me', [29 * X, MY], { url: '={{ $json.me_url }}', ...oAuth, options: { timeout: 20000 } }, { executeOnce: true, ...retry(2, 5000) }));
  add(codeNode('Summary Guard', 'summary_guard.js', [30 * X, MY]));
  add(ifNode('Summary OK?', '!!$json.url', [31 * X, MY]));
  add(http('Send Summary', [32 * X, MY - 40], { method: 'POST', url: '={{ $json.url }}', ...oAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.request) }}',
    options: { timeout: 30000 } }));   // no retry: a retry could send twice
  link('Build Run Output', 'Summary Build'); link('On Error', 'Failure Config'); link('Failure Config', 'Summary Build'); link('Summary Build', 'Mailbox Me'); link('Mailbox Me', 'Summary Guard');
  link('Summary Guard', 'Summary OK?'); link('Summary OK?', 'Send Summary', 0);
  // 2 Dec 2026 (A4): the failure email gets one retry 60 s later, after Sent Items shows it did not go out (never sent twice)
  add(codeNode('Failure Retry?', 'summary_retry_check.js', [33 * X, MY - 40]));
  add({ name: 'Wait Retry', type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [34 * X, MY - 40], parameters: { amount: 60, unit: 'seconds' }, webhookId: uuid('Wait Retry hook') });
  add(http('Sent Items', [35 * X, MY - 40], { url: '={{ $json.sent_url }}', ...oAuth, options: { timeout: 20000 } }, { executeOnce: true, alwaysOutputData: true }));
  add(codeNode('Summary Retry', 'summary_retry.js', [36 * X, MY - 40]));
  add(http('Send Summary Retry', [37 * X, MY - 40], { method: 'POST', url: '={{ $json.url }}', ...oAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.request) }}',
    options: { timeout: 30000 } }));   // no retry: the one retry
  link('Send Summary', 'Failure Retry?'); link('Failure Retry?', 'Wait Retry'); link('Wait Retry', 'Sent Items'); link('Sent Items', 'Summary Retry'); link('Summary Retry', 'Send Summary Retry');
  // score-v33 (19 Nov 2026 eve): the "Refresh notes" link, a branch of its own (it never starts a run). Only
  // tools/refresh_notes_server.mjs on this Mac calls it, with the Run link's private token: it reads the picks' Pipeline rows and
  // Outlook (read only), sets Applied on a pick row whose confirmation email arrived, and returns each pick's notes.md verdict.
  const RY = 1500, RC = `$('Refresh Config').first().json`;
  const rBase = `${RC}.endpoints.graph + '/me/drive/items/' + encodeURIComponent(${RC}.write_workbook_id) + '/workbook/'`;
  add({ name: 'Refresh Notes Link', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [27 * X, RY], webhookId: uuid('refresh notes link'),
    parameters: { httpMethod: 'GET', path: 'refresh-notes-data', responseMode: 'responseNode', options: {} } });
  add(codeNode('Refresh Config', 'config.js', [28 * X, RY]));   // the same Config (private values filled by configure_workflow.mjs)
  add(codeNode('Refresh Start', 'refresh_start.js', [29 * X, RY]));
  add(ifNode('Refresh OK?', '$json.ok === true', [30 * X, RY]));
  add(http('Refresh List', [31 * X, RY - 80], { url: '={{ $json.url }}', ...oAuth, options: { timeout: 30000 } }, { executeOnce: true, alwaysOutputData: true, ...retry(2, 5000) }));
  ['Pipeline', 'Outreach', 'Targets'].forEach((t, i) => add(http('Refresh ' + t, [(32 + i) * X, RY - 80], { url: `={{ ${rBase} + 'tables/' + ${RC}.workbook.${t.toLowerCase()}.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(3, 5000) })));
  add(codeNode('Refresh Candidates', 'refresh_candidates.js', [35 * X, RY - 80]));
  add(ifNode('Any Refresh Mail?', '!!$json.url', [36 * X, RY - 80]));
  add(http('Refresh Mail', [37 * X, RY - 160], { url: '={{ $json.url }}', ...oAuth, options: { timeout: 30000, batching: { batch: { batchSize: 1, batchInterval: 500 } } } }, { onError: 'continueRegularOutput', ...retry(3, 5000) }));
  add(codeNode('Refresh Match', 'refresh_match.js', [38 * X, RY - 80], undefined, { executeOnce: true }));
  add(ifNode('Any Refresh Cells?', '($json.cells || []).length > 0', [39 * X, RY - 80]));
  add(codeNode('Refresh Writes', 'inbox_writes.js', [40 * X, RY - 160]));
  add(http('Write Refresh Cells', [41 * X, RY - 160], { method: 'PATCH', url: `={{ ${rBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')" }}`,
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.values }) }}', options: { timeout: 20000, batching: { batch: { batchSize: 1, batchInterval: 500 } } } }, retry(3, 5000)));
  add(codeNode('Refresh Reply Data', 'refresh_reply.js', [42 * X, RY - 80], undefined, { executeOnce: true }));
  add({ name: 'Refresh Reply', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [43 * X, RY],
    parameters: { respondWith: 'text', responseBody: '={{ $json.page }}', options: { responseCode: '={{ $json.status }}',
      responseHeaders: { entries: [{ name: 'Content-Type', value: 'application/json; charset=utf-8' }] } } } });
  link('Refresh Notes Link', 'Refresh Config'); link('Refresh Config', 'Refresh Start'); link('Refresh Start', 'Refresh OK?');
  link('Refresh OK?', 'Refresh List', 0); link('Refresh OK?', 'Refresh Reply', 1);
  link('Refresh List', 'Refresh Pipeline'); link('Refresh Pipeline', 'Refresh Outreach'); link('Refresh Outreach', 'Refresh Targets'); link('Refresh Targets', 'Refresh Candidates');
  link('Refresh Candidates', 'Any Refresh Mail?'); link('Any Refresh Mail?', 'Refresh Mail', 0); link('Any Refresh Mail?', 'Refresh Match', 1); link('Refresh Mail', 'Refresh Match');
  link('Refresh Match', 'Any Refresh Cells?'); link('Any Refresh Cells?', 'Refresh Writes', 0); link('Any Refresh Cells?', 'Refresh Reply Data', 1);
  link('Refresh Writes', 'Write Refresh Cells'); link('Write Refresh Cells', 'Refresh Reply Data'); link('Refresh Reply Data', 'Refresh Reply');
  // score-v33 (Muiz 19 Nov 19:17): the "Mark sent" link, a branch of its own (never starts a run). Only tools/refresh_notes_server.mjs
  // calls it (http://localhost:5681/mark-sent), with the Run link's token: Date Sent for the notes Muiz sent, then the Outreach sync.
  const MSY = 1750, MC = `$('Mark Config').first().json`;
  const mBase = `${MC}.endpoints.graph + '/me/drive/items/' + encodeURIComponent(${MC}.write_workbook_id) + '/workbook/'`;
  add({ name: 'Mark Sent Link', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [27 * X, MSY], webhookId: uuid('mark sent link'),
    parameters: { httpMethod: 'GET', path: 'mark-sent-data', responseMode: 'responseNode', options: {} } });
  add(codeNode('Mark Config', 'config.js', [28 * X, MSY]));
  add(codeNode('Mark Start', 'mark_start.js', [29 * X, MSY]));
  add(ifNode('Mark OK?', '$json.ok === true', [30 * X, MSY]));
  ['Pipeline', 'Outreach'].forEach((t, i) => add(http('Mark ' + t, [(31 + i) * X, MSY - 80], { url: `={{ ${mBase} + 'tables/' + ${MC}.workbook.${t.toLowerCase()}.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, alwaysOutputData: true, ...retry(3, 5000) })));
  add(codeNode('Mark Match', 'mark_match.js', [33 * X, MSY - 80], undefined, { executeOnce: true }));
  add(ifNode('Any Mark Cells?', '($json.cells || []).length > 0', [34 * X, MSY - 80]));
  add(codeNode('Mark Writes', 'inbox_writes.js', [35 * X, MSY - 160]));
  add(http('Write Mark Cells', [36 * X, MSY - 160], { method: 'PATCH', url: `={{ ${mBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')" }}`,
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.values }) }}', options: { timeout: 20000, batching: { batch: { batchSize: 1, batchInterval: 500 } } } }, retry(3, 5000)));
  add(codeNode('Mark Reply Data', 'mark_reply.js', [37 * X, MSY - 80], undefined, { executeOnce: true }));
  add({ name: 'Mark Reply', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [38 * X, MSY],
    parameters: { respondWith: 'text', responseBody: '={{ $json.page }}', options: { responseCode: '={{ $json.status }}',
      responseHeaders: { entries: [{ name: 'Content-Type', value: 'application/json; charset=utf-8' }] } } } });
  link('Mark Sent Link', 'Mark Config'); link('Mark Config', 'Mark Start'); link('Mark Start', 'Mark OK?');
  link('Mark OK?', 'Mark Pipeline', 0); link('Mark OK?', 'Mark Reply', 1);
  link('Mark Pipeline', 'Mark Outreach'); link('Mark Outreach', 'Mark Match');
  link('Mark Match', 'Any Mark Cells?'); link('Any Mark Cells?', 'Mark Writes', 0); link('Any Mark Cells?', 'Mark Reply Data', 1);
  link('Mark Writes', 'Write Mark Cells'); link('Write Mark Cells', 'Mark Reply Data'); link('Mark Reply Data', 'Mark Reply');
  // score-v23: waiting roles already in Holds ("not scored") are updated in place (Date, Reason, Run ID), through Graph
  add(codeNode('Holds Rows to Update', 'holds_rows_upd.js', [28 * X, -550]));
  add(http('Holds Range', [29 * X, -550], { url: `={{ ${plBase} + 'tables/' + ${CFG}.workbook.holds.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, ...retry(5, 5000) }));
  add(codeNode('Holds Updates', 'holds_updates.js', [30 * X, -550], undefined, { alwaysOutputData: true }));   // none = one empty item, for Any Holds Updates?
  add(http('Update Holds', [31 * X, -550], { method: 'PATCH', url: `={{ ${plBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')" }}`,
    // 20 Nov 2026: run 711's 447 single-cell writes all got Graph 429: one write per row, paced (one every 0.7 s) with 5 tries 5 s apart,
    // and whatever still fails goes to one "(holds update)" Holds row (Holds Update Fails)
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.values }) }}',
    options: { timeout: 20000, batching: { batch: { batchSize: 1, batchInterval: 700 } } } }, retry(5, 5000)));
  add(codeNode('Holds Update Fails', 'holds_update_fails.js', [32 * X, -620]));
  add(appendTable('Add Update Fails Hold', 'holds', [33 * X, -620], { onError: 'continueRegularOutput' }));
  link('Update Holds', 'Holds Update Fails'); link('Holds Update Fails', 'Add Update Fails Hold');
  link('Build Run Output', 'Holds Rows to Update'); link('Holds Rows to Update', 'Holds Range'); link('Holds Range', 'Holds Updates'); link('Holds Updates', 'Any Holds Updates?');
  link('Any Holds Updates?', 'Update Holds', 0);
  // score-v23: the weekly Holds archive, after Update Holds (the deletes shift rows up, so the in-place updates go first).
  // The CSV is saved first; the deletes go one at a time, bottom-up, never retried (a retry could delete twice)
  add(ifNode('Any Holds Updates?', '!!$json.address', [31 * X - 110, -550]));
  add(codeNode('Holds Archive', 'holds_archive.js', [30 * X, -510]));
  add({ name: 'Save Holds Archive', type: 'n8n-nodes-base.readWriteFile', typeVersion: 1, position: [31 * X, -510], onError: 'continueRegularOutput', alwaysOutputData: false,
    parameters: { operation: 'write', fileName: '={{ $json.path }}', dataPropertyName: 'data', options: {} } });
  add(codeNode('Holds Archive Deletes', 'holds_archive_deletes.js', [32 * X, -510]));
  add(http('Delete Old Holds', [33 * X, -510], { method: 'POST', url: `={{ ${plBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')/delete" }}`,
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={"shift":"Up"}', options: { timeout: 30000, batching: { batch: { batchSize: 1, batchInterval: 300 } } } }));
  add(codeNode('Holds Archive Row', 'holds_archive_row.js', [34 * X, -510]));
  add(appendTable('Add Archive Hold', 'holds', [35 * X, -510], { onError: 'continueRegularOutput' }));
  link('Update Holds', 'Holds Archive'); link('Any Holds Updates?', 'Holds Archive', 1); link('Holds Archive', 'Save Holds Archive'); link('Save Holds Archive', 'Holds Archive Deletes');
  link('Holds Archive Deletes', 'Delete Old Holds'); link('Delete Old Holds', 'Holds Archive Row'); link('Holds Archive Row', 'Add Archive Hold');
  // C1: follow-up drafts. Outreach holds formulas, so only each row's Follow-up (draft) cell is written, through Graph
  add(codeNode('Follow-up Rows', 'followup_rows.js', [28 * X, -400]));
  add(http('Outreach Range', [29 * X, -400], { url: `={{ ${plBase} + 'tables/' + ${CFG}.workbook.outreach.table + '/range?$select=address,values' }}`, ...gAuth, options: { timeout: 20000 } },
    { executeOnce: true, ...retry(5, 5000) }));
  add(codeNode('Follow-up Updates', 'followup_updates.js', [30 * X, -400]));
  add(http('Write Follow-ups', [31 * X, -400], { method: 'PATCH', url: `={{ ${plBase} + "worksheets('" + encodeURIComponent($json.sheet.replace(/'/g, "''")) + "')/range(address='" + $json.address + "')" }}`,
    ...gAuth, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ values: $json.values }) }}', options: { timeout: 20000 } }, retry(3, 5000)));
  // C3: alumni. One Google search per Tier A company this run (planned by Build Run Output), then Outreach rows Type Alumni
  // and one Holds row per search, each appended by its own node
  add(codeNode('Alumni Searches', 'alumni_searches.js', [28 * X, -550]));
  add(serper('Serper Alumni', [29 * X, -550], '$json.body'));
  add(codeNode('Alumni Rows', 'alumni_rows.js', [30 * X, -550]));
  add(codeNode('Alumni Outreach Rows', 'alumni_out.js', [31 * X, -620], { __TABLE__: 'outreach' }));
  add(appendTable('Add Alumni Outreach', 'outreach', [32 * X, -620], { onError: 'continueRegularOutput' }));
  add(codeNode('Alumni Hold Rows', 'alumni_out.js', [31 * X, -480], { __TABLE__: 'holds' }));
  add(appendTable('Add Alumni Holds', 'holds', [32 * X, -480], { onError: 'continueRegularOutput' }));
  link('Build Run Output', 'Alumni Searches'); link('Alumni Searches', 'Serper Alumni'); link('Serper Alumni', 'Alumni Rows');
  link('Alumni Rows', 'Alumni Outreach Rows'); link('Alumni Outreach Rows', 'Add Alumni Outreach'); link('Alumni Rows', 'Alumni Hold Rows'); link('Alumni Hold Rows', 'Add Alumni Holds');
  link('Build Run Output', 'Follow-up Rows'); link('Follow-up Rows', 'Outreach Range'); link('Outreach Range', 'Follow-up Updates'); link('Follow-up Updates', 'Write Follow-ups');
  // the Runs row: if Microsoft drops the connection, wait, read Runs again and add the row once more only if it is
  // missing; if that fails too, the row goes to Holds (stage "runs") and the next run adds it
  const yR = -100 + 5 * 150;
  add(codeNode('Runs Saved?', 'runs_saved.js', [30 * X, yR]));
  add({ name: 'Wait (Runs)', type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [31 * X, yR], parameters: { amount: 30, unit: 'seconds' }, webhookId: uuid('Wait (Runs)hook') });
  add(xl('Read Runs Again', [32 * X, yR], { resource: 'table', operation: 'getRows', workbook: wbRL('write_workbook_id'), worksheet: sheetRL('runs'), table: tableRL('runs'),
    returnAll: true, rawData: false, filters: {} }, { executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', ...xlRetry }));
  add(codeNode('Runs Retry', 'runs_retry.js', [33 * X, yR]));
  add(appendTable('Add to Runs (retry)', 'runs', [34 * X, yR], { onError: 'continueRegularOutput' }));
  add(codeNode('Runs Retry Done', 'runs_retry_done.js', [35 * X, yR]));
  add(appendTable('Add Runs Note to Holds', 'holds', [36 * X, yR], { onError: 'continueRegularOutput', ...xlRetry }));
  link('Add to Runs', 'Runs Saved?'); link('Runs Saved?', 'Wait (Runs)'); link('Wait (Runs)', 'Read Runs Again'); link('Read Runs Again', 'Runs Retry');
  link('Runs Retry', 'Add to Runs (retry)'); link('Add to Runs (retry)', 'Runs Retry Done'); link('Runs Retry Done', 'Add Runs Note to Holds');
  link('Loop Contacts', 'Build Run Output', 0); link('Any Candidates?', 'Build Run Output', 1); link('Any Pending?', 'Build Run Output', 1);

  add({ name: 'Setup Note', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-20, -380], parameters: { width: 780, height: 440, content:
    `# Job Search Agent\n### 1. **Config**: your workbook ID (+ test copy ID), profile, templates, markets, caps\n### 2. Workbook: prepared with tools/upgrade_tracker.py (tables PipelineTbl, OutreachTbl, TargetsTbl, HoldsTbl, RunsTbl, SuppressionTbl)\n### 3. **Excel** nodes (Read / Add / Update): select your Microsoft Excel credential\n### 4. **LLM ... via Gemini** nodes: credential \`Gemini\`; **via Groq** nodes: credential \`Groq\` (Header Auth \`Authorization\` = \`Bearer YOUR_KEY\`)\n### 5. **Serper** nodes: header \`X-API-KEY\` = Serper key\n### 6. **Hunter** nodes: header \`X-API-KEY\` = Hunter key\n### 7. Execute workflow = dry run (no Hunter; writes only to the test copy). Activate for the daily run.\nNothing is ever sent. Roles go to Pipeline as Shortlisted; drafts go to Outreach; every skip gets a Holds row with a reason.` } });
  return { name: 'Job Search Agent', nodes: w.nodes, connections: w.connections, settings: { executionOrder: 'v1', timezone: 'Asia/Karachi' }, pinData: {}, active: false };
}

const out = path.join(ROOT, 'workflow');
fs.mkdirSync(out, { recursive: true });
const daily = buildDaily();
fs.writeFileSync(path.join(out, 'job_search_agent.json'), JSON.stringify(daily, null, 2) + '\n');
console.log(`daily: ${daily.nodes.length} nodes`);
export { buildDaily };
