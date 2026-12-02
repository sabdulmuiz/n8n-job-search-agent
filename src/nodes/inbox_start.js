// INBOX, step 1 (Batch E3): the Outlook listing of the last inbox.days days, every folder (read only). Off = no item.
// 27 Nov 2026: after a pause or failed runs, it reads back to the day before the last live run in Runs (at most catchup_max_days),
// so mail that came while the agent did not run is not missed (22-25 Nov). More days list more messages (up to 1000).
//@helpers
const I = CFG.inbox || {};
if (!I.enabled || backlogRun()) return [];   // 2 Dec 2026 (Part G): the evening backlog run reads no mail
const dayMs = 864e5;
let lastLive = null;
for (const r of readRows('Read Runs')) {
  if (lc(cellOf(r, 'mode', 'Mode')) !== 'live') continue;
  const ms = toMs(cellOf(r, 'date', 'Date'));
  if (Number.isFinite(ms) && ms < CFG.started_ms - 3600e3 && (lastLive == null || ms > lastLive)) lastLive = ms;
}
const days = Number(I.days || 2), maxDays = Number(I.catchup_max_days || 14);
const gap = lastLive == null ? days : Math.ceil((CFG.started_ms - lastLive) / dayMs) + 1;
const useDays = Math.min(maxDays, Math.max(days, gap));
const since = new Date(CFG.started_ms - useDays * dayMs).toISOString().replace(/\.\d+Z$/, 'Z');
const top = Math.min(1000, Math.ceil(Number(I.max_list || 250) * Math.max(1, useDays / days)));
const q = `$filter=${encodeURIComponent('receivedDateTime ge ' + since)}&$select=id,subject,from,receivedDateTime&$top=${top}&$orderby=${encodeURIComponent('receivedDateTime desc')}`;
return [{ json: { url: `${CFG.endpoints.graph}/me/messages?${q}`, since, days: useDays, catch_up: useDays > days, last_live: lastLive ? new Date(lastLive).toISOString().slice(0, 16) : '' } }];
