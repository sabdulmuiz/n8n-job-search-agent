// 20 Nov 2026: which Pipeline rows already have their job text saved (pick_texts.json in files_dir, by Pipeline ID and job link),
// read at the start of the run so the daily picks (Build Run Output) can leave out a row whose text the agent never had.
// No file (first run, tests, dry runs) = ok false: then nothing is left out for that reason.
//@helpers
let store = null;
try { const b = ($input.first() || {}).binary; if (b && b.data) store = JSON.parse((await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8')); } catch (e) { store = null; }
if (!store || typeof store !== 'object' || Array.isArray(store)) return [{ json: { ok: false, lens: {}, fails: {} } }];
const lens = {}, fails = {};   // fails: 27 Nov 2026, rows whose re-score failed (date), so they are not read again every day
for (const [k, v] of Object.entries(store)) { lens[k] = String((v && v.jd) || '').length; if (v && v.rescore && v.rescore.ok === false) fails[k] = v.rescore.date || v.date || ''; }
return [{ json: { ok: true, lens, fails } }];
