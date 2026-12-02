// REFRESH NOTES, step 1 (score-v33, 19 Nov 2026 eve): GET /webhook/refresh-notes-data?date=YYYY-MM-DD&ids=83,90 with the token in
// the X-Agent-Token header (never in the link).
// Called only by tools/refresh_notes_server.mjs on this Mac (127.0.0.1:5681), which reads notes.md and the private token. The
// same token as the Run link (Config run_link.token_sha256); anything else is refused and nothing is read or written.
// Output: the Outlook listing of mail since the picks' day (read only), or a refusal for the reply.
//@helpers
const W = (() => { try { return $('Refresh Notes Link').first().json || {}; } catch (e) { return {}; } })();
const q = W.query || {}, tok = String((W.headers || {})['x-agent-token'] || '');
const no = (status, why) => [{ json: { ok: false, status, page: JSON.stringify({ done: false, why }) } }];
const want = lc((CFG.run_link || {}).token_sha256 || '');
if (!want || !tok || sha256(tok) !== want) return no(403, 'link not recognised');
const date = String(q.date || '');
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z'))) return no(400, 'date must be YYYY-MM-DD');
const ids = [...new Set(String(q.ids || '').split(',').map(s => s.trim()).filter(s => /^\d{1,6}$/.test(s)))].slice(0, 40);
if (!ids.length) return no(400, 'no Pipeline IDs given');
if (!CFG.excel_workbook_id) return no(503, 'no workbook set in Config');
// confirmations since the picks were made: from the start of that day (Pakistan time is 5 hours ahead of UTC; 6 hours of margin)
const since = new Date(Date.parse(date + 'T00:00:00Z') - 6 * 3600e3).toISOString().replace(/\.\d+Z$/, 'Z');
const I = CFG.inbox || {};
const qs = `$filter=${encodeURIComponent('receivedDateTime ge ' + since)}&$select=id,subject,from,receivedDateTime&$top=${Number(I.max_list || 250)}&$orderby=${encodeURIComponent('receivedDateTime desc')}`;
return [{ json: { ok: true, date, ids, since, url: `${CFG.endpoints.graph}/me/messages?${qs}` } }];
