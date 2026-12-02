// FAILURE EMAIL RETRY, step 2 (2 Dec 2026, A4): never twice. If Sent Items could not be read, or it already holds an email
// with this subject from the last hour (the first try got through after all), nothing is sent. Otherwise the request
// Summary Guard checked (one recipient, his own address) goes out once more, with no further retry.
//@helpers
const S = $('Summary Guard').first().json || {};
if (!S.url || !S.request) return [];
const subject = String(((S.request || {}).message || {}).subject || '');
const r = ($input.first() || {}).json || {};
if (r.error || !Array.isArray(r.value)) return [];
const hour = Date.now() - 3600000;
const already = r.value.some(m => String(m.subject || '') === subject && Date.parse(m.sentDateTime || '') >= hour);
if (already) return [];
return [{ json: { url: S.url, request: S.request } }];
