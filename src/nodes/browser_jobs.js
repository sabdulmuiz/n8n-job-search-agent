// BROWSER JOBS (score-v29, Batch F): today's browser run (tools/browser_reader.mjs, before the run) as read by Read Browser
// Jobs from browser_jobs.json in files_dir. The careers reader "browser" takes each site's postings from here. A file older
// than browser_reader.max_age_hours, or none, means the Browser sites count as not read today.
//@helpers
const BR = CFG.browser_reader || {};
if (BR.enabled === false) return [{ json: { why: 'browser reader off in Config' } }];
let data = null;
try { const b = ($input.first() || {}).binary; if (b && b.data) data = JSON.parse((await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8')); } catch (e) { data = null; }
if (!data || !Array.isArray(data.sites)) return [{ json: { why: 'no browser_jobs.json' } }];
const age = (CFG.started_ms - Date.parse(data.written_at || 0)) / 36e5;
if (!(age >= -1 && age <= (BR.max_age_hours || 20))) return [{ json: { why: `browser_jobs.json is from ${String(data.written_at || '?').slice(0, 16)} (older than ${BR.max_age_hours || 20} hours)` } }];
return [{ json: { browser: { written_at: data.written_at, seconds: data.seconds, power: data.power || null, sites: data.sites.map(s => ({ board: s.board, status: s.status, note: s.note, ats_seen: s.ats_seen || [], postings: s.postings || [] })) } } }];
