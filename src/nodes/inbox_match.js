// INBOX, step 3 (Batch E3): each email read in full is sorted and matched (code only), then every change is planned as cell
// writes on the three tables (with the Outreach sync and the 90-day unpark). Writes happen only on live runs with
// inbox.write; otherwise the plan is a preview (inbox_<date>.json in files_dir). Email text is untrusted data.
//@helpers
//@inbox
const tbl = n => { try { return ibTable($(n).first().json); } catch (e) { return ibTable(null); } };
const pipe = tbl('Inbox Pipeline'), outr = tbl('Inbox Outreach'), targ = tbl('Inbox Targets');
const ctx = inboxContext(pipe, outr, targ);
let mails = [];
try { mails = $('Inbox Mail').all().map(i => i.json || {}).filter(m => m.id); } catch (e) { mails = []; }
let listed = 0; try { listed = ($('Inbox Candidates').first().json || {}).listed || 0; } catch (e) {}
const matches = mails.map(m => inboxMatch(m, ctx));
// 19 Nov 2026: the date for an empty Applied Date: on a morning run (schedule or catch-up) the previous run's day, else today
let fillDate = CFG.today;
if (['schedule', 'catchup'].includes(CFG.trigger)) {
  let prev = 0; const todayDay = xlDate(CFG.today);
  try { for (const r of readRows('Read Runs')) { const d = Math.floor(Number(cellOf(r, 'date'))); if (d > prev && d < todayDay) prev = d; } } catch (e) {}
  if (prev) fillDate = xlToIso(prev);
}
const plan = inboxPlan(matches, pipe, outr, targ, CFG.today, { fillDate });
const write = !!(CFG.inbox || {}).write && CFG.write_enabled && !CFG.dry_run;
const summary = {
  date: CFG.today, run_id: CFG.run_id, write, listed, read: mails.length,
  matched: matches.filter(m => !m.why).map(m => ({ date: m.date, type: m.type, company: m.company, pipeline_id: m.pid || '', from: m.from, subject: m.subject })),
  not_matched: matches.filter(m => m.why && m.why !== 'not a status email').map(m => ({ date: m.date, type: m.type || '', company: m.company || '', from: m.from, subject: m.subject, why: m.why })),
  other: matches.filter(m => m.why === 'not a status email').length,
  changes: plan.lines, cells: plan.cells.map(c => ({ sheet: c.sheet, address: c.address, value: c.values[0][0], what: c.what }))
};
return [{ json: { summary, cells: write ? plan.cells : [] } }];
