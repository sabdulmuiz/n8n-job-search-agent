// Holds hygiene (score-v23), step 1: the waiting roles already listed in Holds ("not scored") whose row is updated in place
// this run, and whether the weekly archive is due (holds_archive: live runs, on weekly_day). Nothing to do = no item, so
// Holds Range is not read.
//@helpers
const B = $('Build Run Output').first().json;
const HA = CFG.holds_archive || {};
const archive = !!(B.write && !CFG.dry_run && HA.enabled && clean((CFG.sponsor_check || {}).files_dir)
  && (HA.weekly_day == null || new Date(CFG.today + 'T12:00:00Z').getUTCDay() === Number(HA.weekly_day)));
const holds_update = B.write ? (B.holds_update || []) : [];
return holds_update.length || archive ? [{ json: { holds_update, archive } }] : [];
