// REFRESH NOTES, step 2 (score-v33): which listed messages to read in full (same rule as inbox tracking: a tracked company's
// domain, an application system, LinkedIn Easy Apply). None = one empty item.
//@helpers
//@inbox
const tbl = n => { try { return ibTable($(n).first().json); } catch (e) { return ibTable(null); } };
const ctx = inboxContext(tbl('Refresh Pipeline'), tbl('Refresh Outreach'), tbl('Refresh Targets'));
let list = [];
try { list = ($('Refresh List').first().json || {}).value || []; } catch (e) { list = []; }
const pick = list.map(m => ({ m, kind: inboxCandidate(m, ctx) })).filter(x => x.kind).slice(0, Number((CFG.inbox || {}).max_read || 40));
if (!pick.length) return [{ json: { listed: list.length } }];
return pick.map(x => ({ json: { url: `${CFG.endpoints.graph}/me/messages/${encodeURIComponent(x.m.id)}?$select=id,subject,from,receivedDateTime,body`, kind: x.kind, listed: list.length } }));
