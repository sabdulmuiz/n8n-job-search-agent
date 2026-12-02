// FAILURE EMAIL RETRY, step 1 (2 Dec 2026, A4): only for the failure email (the On Error branch) whose Send Summary failed
// (a Mac just woken, no network yet). It waits 60 s (Wait Retry), then Sent Items is read before the one retry.
// The morning summary is never retried here.
//@helpers
let err = null;
try { err = $('On Error').first().json; } catch (e) { err = null; }
if (!err) return [];
const r = ($input.first() || {}).json || {};
if (!r.error) return [];
return [{ json: { sent_url: `${CFG.endpoints.graph}/me/mailFolders/sentitems/messages?$top=10&$select=subject,sentDateTime&$orderby=sentDateTime desc`,
  first_error: String((r.error && (r.error.message || r.error)) || '').slice(0, 200) } }];
