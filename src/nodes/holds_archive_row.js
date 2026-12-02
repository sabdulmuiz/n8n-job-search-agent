// Holds hygiene (score-v23), weekly archive, step 3: one Holds row "(holds archive)" saying what moved. Runs once, after the
// deletes. (A failed save deletes nothing and adds no row; the run's Save Holds Archive node shows the error.)
//@helpers
const A = $('Holds Archive').first().json;
let deleted = 0, failed = 0, saved = true;
try { saved = !(($('Save Holds Archive').first().json || {}).error); } catch (e) { saved = false; }
try { for (const it of $('Delete Old Holds').all()) { if ((it.json || {}).error) failed++; else deleted++; } } catch (e) { }
const reason = !saved ? `Archive not saved (${A.path}); no Holds rows were removed.`
  : `Moved ${A.rows} Holds rows from ${A.oldest} to ${A.newest} (older than ${(CFG.holds_archive || {}).keep_days || 14} days) to ${A.path}; `
    + `${deleted} of ${A.blocks.length} blocks removed from the table${failed ? `, ${failed} failed (those rows are still in the table and the file)` : ''}.`;
const h = holdRow('(holds archive)', '', 'clean-up', reason, '', '');
return [{ json: { 'Date': xlDate(h.date), 'Company': h.company, 'Role': h.role, 'Stage': h.stage, 'Reason': reason.slice(0, 2000), 'Job Link': '', 'Domain': '', 'Run ID': h.run_id } }];
