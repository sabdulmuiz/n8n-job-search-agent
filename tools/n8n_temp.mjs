// Runs a temporary n8n workflow once, then deletes it, so TEMP workflows don't build up in n8n.
// Used by tools/check_workbook.mjs and the private Graph helpers.
//
// runTemp(workflow) imports the workflow with the n8n CLI, executes it and returns the parsed run result.
// Afterwards it imports a one-node-per-delete cleanup workflow that deletes the TEMP workflow and then itself
// through this n8n's own API (DELETE /api/v1/workflows/{id}), with the "n8n API key" header credential.
// The credential id comes from N8N_API_CREDENTIAL or private/credentials.json (key "n8n_api"); without one,
// the TEMP workflow stays and a note says so.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const N8N = process.env.N8N_BIN || '/usr/local/lib/node_modules/n8n/bin/n8n';
const ENV = { ...process.env, N8N_RUNNERS_BROKER_PORT: process.env.N8N_RUNNERS_BROKER_PORT || '5689' };
const API = process.env.N8N_API_URL || 'http://localhost:5678/api/v1';
const CLEANUP = 'tmpCleanup01';

function apiCredential() {
  if (process.env.N8N_API_CREDENTIAL) return { id: process.env.N8N_API_CREDENTIAL, name: 'n8n API key' };
  try {
    const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/credentials.json'), 'utf8')).n8n_api;
    return c && c.id ? { id: c.id, name: c.name || 'n8n API key' } : null;
  } catch { return null; }
}

function importAndRun(wf) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-temp-'));
  const file = path.join(tmp, 'wf.json');
  fs.writeFileSync(file, JSON.stringify(wf));
  try {
    execFileSync('node', [N8N, 'import:workflow', '--input=' + file], { env: ENV, stdio: 'ignore' });
    let raw = '';
    try { raw = execFileSync('node', [N8N, 'execute', '--id=' + wf.id, '--rawOutput'], { env: ENV, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); }
    catch (e) { raw = String(e.stdout || ''); }
    const j = JSON.parse(raw.slice(raw.indexOf('{')));
    return (j.data || j).resultData;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Deletes the given workflow ids, then the cleanup workflow itself. Returns the ids n8n confirmed deleted.
export function deleteTemp(ids) {
  const cred = apiCredential();
  if (!cred) { console.error('Note: no n8n API credential found; TEMP workflow(s) left in n8n: ' + ids.join(', ')); return []; }
  const nodes = [{ id: 's', name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} }];
  const connections = {};
  let prev = 'Start';
  [...ids, CLEANUP].forEach((id, i) => {
    const name = `Delete ${i} ${id}`;
    nodes.push({ id: 'd' + i, name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [200 * (i + 1), 0], executeOnce: true,
      alwaysOutputData: true, onError: 'continueRegularOutput', credentials: { httpHeaderAuth: cred },
      parameters: { method: 'DELETE', url: `${API}/workflows/${id}`, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
        options: { response: { response: { fullResponse: true, neverError: true } } } } });
    connections[prev] = { main: [[{ node: name, type: 'main', index: 0 }]] };
    prev = name;
  });
  let rd;
  try { rd = importAndRun({ id: CLEANUP, name: 'TEMP cleanup (safe to delete)', active: false, settings: {}, nodes, connections }); }
  catch (e) { console.error('Note: TEMP cleanup failed (' + e.message + '); delete these in n8n by hand: ' + ids.join(', ')); return []; }
  const done = [];
  ids.forEach((id, i) => {
    const run = (rd.runData[`Delete ${i} ${id}`] || [])[0];
    const it = run && (((run.data || {}).main || [[]])[0] || [])[0];
    if (it && it.json.statusCode === 200) done.push(id);
    else console.error(`Note: TEMP workflow ${id} not deleted (status ${it ? it.json.statusCode : 'none'}).`);
  });
  return done;
}

// Imports and runs a TEMP workflow once, deletes it, and returns its resultData.
export function runTemp(wf) {
  try { return importAndRun(wf); }
  finally { deleteTemp([wf.id]); }
}
