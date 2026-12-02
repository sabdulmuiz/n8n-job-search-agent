// STOP LOG (code, 2 Dec 2026, A1): a run the guard stopped (mode "stopped") appends one line to guard_log.txt in the
// agent's files folder, saying whether its Runs row was written. The daily review reads this file, so a stop shows
// even when the workbook could not be reached. Paused rows and runs that go ahead write nothing here.
//@helpers
const g = $('Control Done').first().json;
const row = g.paused_run_row;
if (!row || row.mode !== 'stopped') return [];
const dir = String(((CFG.sponsor_check || {}).files_dir) || '').replace(/\/+$/, '');
if (!dir) return [];
const r = (() => { try { return $('Add Paused Run').first().json || {}; } catch (e) { return { error: 'not run' }; } })();
const failed = !!r.error;
const why = failed ? String((r.error && (r.error.message || r.error)) || 'no reply').slice(0, 160) : '';
const line = `${CFG.started || CFG.today}\t${row.run_id}\tstopped\t${g.trigger}\t${row.note}\tRuns row ${failed ? 'NOT written (' + why + ')' : 'written'}\n`;
return [{ json: { path: dir + '/guard_log.txt', line }, binary: { data: { data: Buffer.from(line).toString('base64'), mimeType: 'text/plain', fileName: 'guard_log.txt' } } }];
