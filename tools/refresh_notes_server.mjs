// The "Refresh notes" link (score-v33, 19 Nov 2026 eve): http://localhost:5681/refresh-notes?date=YYYY-MM-DD
// Prompt 2 (private/Applications/chrome_prompts.md) opens it before sending LinkedIn notes. Listens on 127.0.0.1 only, so
// nothing outside this Mac can reach it. For that day's notes.md (private/Applications/<date>/notes.md) it:
//   1. reads the Pipeline IDs of the entries,
//   2. asks the workflow's own webhook (n8n on localhost, with the private token from ~/.job-search-agent/token in a header) to
//      check those rows and Outlook for application confirmations; a pick row before Applied with a matching confirmation
//      becomes Applied there (inbox tracking's rules),
//   3. rewrites each entry's "When:" line: READY (Applied), WAIT (not applied yet) or SKIP (<status>); nothing else changes,
//   4. answers with a short plain page: "done" and company -> READY / WAIT / SKIP.
// No paid calls, nothing sent. If the workflow can't be reached, notes.md is left as it is and the page says why.
// The same server also serves the Mark Sent link, /mark-sent (see handleMark).
// Kept running by the LaunchAgent tools/catchup/install_refresh_notes.sh installs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseNotes, rewriteWhen, okDate, plainPage, markPage } from './refresh_notes_lib.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.REFRESH_NOTES_PORT || 5681);
const N8N = process.env.REFRESH_NOTES_N8N || 'http://127.0.0.1:5678/webhook/refresh-notes-data';
const N8N_MARK = process.env.MARK_SENT_N8N || 'http://127.0.0.1:5678/webhook/mark-sent-data';
const APPS = process.env.REFRESH_NOTES_DIR || path.join(REPO, 'private', 'Applications');
const TOKEN_FILE = process.env.REFRESH_NOTES_TOKEN_FILE || path.join(os.homedir(), '.job-search-agent', 'token');
const log = (...a) => console.log(new Date().toISOString(), ...a);

const send = (res, code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); };

const readToken = () => { try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch (e) { return ''; } };

// The Mark Sent link (score-v33, Muiz 19 Nov 19:17): http://localhost:5681/mark-sent?date=YYYY-MM-DD&ids=83,90 (the Linked Pipeline
// IDs of the notes Muiz sent). Prompt 2 step 5 opens it. The workflow fills Date Sent (only when empty) and moves the Pipeline row
// through the Outreach sync. The contact's name comes from that day's notes.md when there is one. notes.md is not changed.
export const handleMark = async (u, fetchFn = fetch) => {
  const date = u.searchParams.get('date') || '';
  if (!okDate(date)) return [400, 'not done: date must be YYYY-MM-DD\n'];
  const ids = String(u.searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ids.length) return [400, 'not done: give the Linked Pipeline IDs, e.g. ids=83,90\n'];
  const names = {};
  const file = path.join(APPS, date, 'notes.md');
  if (fs.existsSync(file)) for (const e of parseNotes(fs.readFileSync(file, 'utf8'))) if (e.id && e.name && !names[e.id]) names[e.id] = e.name;
  const token = readToken();
  if (!token) return [503, 'not done: no private token on this Mac (run tools/catchup/install_catchup.sh); nothing marked\n'];
  let data;
  try {
    const r = await fetchFn(`${N8N_MARK}?date=${encodeURIComponent(date)}&ids=${encodeURIComponent(ids.join(','))}&names=${encodeURIComponent(JSON.stringify(names))}`,
      { headers: { 'X-Agent-Token': token }, signal: AbortSignal.timeout(120000) });
    data = JSON.parse(await r.text());
    if (!r.ok || !data.done) return [502, `not done: the workflow said ${r.status} ${data.why || ''}; nothing marked\n`];
  } catch (e) { return [502, `not done: the workflow could not be reached (${String(e.message || e).slice(0, 80)}); nothing marked\n`]; }
  const extra = [...(data.changes || []).map(c => 'Tracker: ' + c),
    ...((data.write_errors || []).length ? [`Tracker write failed for ${data.write_errors.length} cell(s): check those rows.`] : []),
    ...(data.write === false ? ['Preview only: inbox writing is off in Config, so nothing was written.'] : [])];
  log(`mark sent ${date}: ${ids.length} ids, ${(data.changes || []).length} tracker changes`);
  return [200, markPage(date, data.results || [], extra)];
};

export const handle = async (url, fetchFn = fetch) => {
  const u = new URL(url, 'http://127.0.0.1');
  if (u.pathname === '/mark-sent') return handleMark(u, fetchFn);
  if (u.pathname !== '/refresh-notes') return [404, 'not found\n'];
  const date = u.searchParams.get('date') || '';
  if (!okDate(date)) return [400, 'not done: date must be YYYY-MM-DD\n'];
  const file = path.join(APPS, date, 'notes.md');
  if (!fs.existsSync(file)) return [404, `not done: no notes.md for ${date}\n`];
  const md = fs.readFileSync(file, 'utf8');
  const ids = [...new Set(parseNotes(md).map(e => e.id).filter(Boolean))];
  if (!ids.length) return [200, `done\n\nNo entries with a Pipeline ID in notes.md for ${date}; nothing to check.\n`];
  const token = readToken();
  if (!token) return [503, 'not done: no private token on this Mac (run tools/catchup/install_catchup.sh); notes.md unchanged\n'];
  let data;
  try {
    const r = await fetchFn(`${N8N}?date=${encodeURIComponent(date)}&ids=${ids.join(',')}`, { headers: { 'X-Agent-Token': token }, signal: AbortSignal.timeout(180000) });
    data = JSON.parse(await r.text());
    if (!r.ok || !data.done) return [502, `not done: the workflow said ${r.status} ${data.why || ''}; notes.md unchanged\n`];
  } catch (e) { return [502, `not done: the workflow could not be reached (${String(e.message || e).slice(0, 80)}); notes.md unchanged\n`]; }
  const verdicts = Object.fromEntries((data.picks || []).map(p => [String(p.id), p.when]));
  const { md: next, changed } = rewriteWhen(md, verdicts);
  if (next !== md) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, next); fs.renameSync(tmp, file); }
  const extra = [
    ...(data.changes || []).map(c => 'Tracker: ' + c),
    ...(data.write_errors || []).length ? [`Tracker write failed for ${data.write_errors.length} cell(s); those rows keep their old status.`] : [],
    changed.length ? `notes.md: ${changed.length} When line(s) updated.` : 'notes.md: no change.'
  ];
  log(`refresh ${date}: ${ids.length} entries, ${changed.length} changed, ${(data.changes || []).length} tracker changes`);
  return [200, plainPage(date, data.picks || [], extra)];
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = http.createServer(async (req, res) => {
    // only this Mac: the socket is bound to 127.0.0.1, and a page that names another host (DNS rebinding) is refused
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1'].includes(host)) return send(res, 403, 'not allowed\n');
    if (req.method !== 'GET') return send(res, 405, 'GET only\n');
    try { const [code, text] = await handle(req.url); send(res, code, text); } catch (e) { log('error', e); send(res, 500, 'not done: error; notes.md unchanged\n'); }
  });
  server.listen(PORT, '127.0.0.1', () => log(`refresh notes link on http://localhost:${PORT}/refresh-notes?date=YYYY-MM-DD`));
}
