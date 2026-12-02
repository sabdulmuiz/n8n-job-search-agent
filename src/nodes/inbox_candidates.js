// INBOX, step 2 (Batch E3): which listed messages to read in full (a tracked company's domain, an application system, or an
// Outreach contact; at most inbox.max_read). The three tables were read through Graph just before. None = one empty item.
//@helpers
//@inbox
const tbl = n => { try { return ibTable($(n).first().json); } catch (e) { return ibTable(null); } };
const ctx = inboxContext(tbl('Inbox Pipeline'), tbl('Inbox Outreach'), tbl('Inbox Targets'));
let list = [];
try { list = ($('Inbox List').first().json || {}).value || []; } catch (e) { list = []; }
// 27 Nov 2026: a catch-up over more days reads proportionally more candidate messages
const catchF = (() => { try { const d = Number(($('Inbox Start').first().json || {}).days) || 0, b = Number((CFG.inbox || {}).days || 2); return Math.max(1, Math.ceil(d / b)); } catch (e) { return 1; } })();
const pick = list.map(m => ({ m, kind: inboxCandidate(m, ctx) })).filter(x => x.kind).slice(0, Number((CFG.inbox || {}).max_read || 40) * catchF);
if (!pick.length) return [{ json: { listed: list.length } }];
return pick.map(x => ({ json: { url: `${CFG.endpoints.graph}/me/messages/${encodeURIComponent(x.m.id)}?$select=id,subject,from,receivedDateTime,body`, kind: x.kind, listed: list.length } }));
