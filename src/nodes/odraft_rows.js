// OUTLOOK DRAFTS, step 1 (Batch E4): which Outreach rows get an Outlook draft. The Outreach table was read through Graph just
// before (after this run's rows and the inbox changes), then Pipeline. A row qualifies with Channel Email, Email Status valid, an
// email in Email, an email draft ("Subject: ...", blank line, body), no Date Sent, no "In Outlook drafts" Notes line, and a
// Linked Pipeline ID whose Status is Shortlisted or Applied (draft_statuses).
// Live runs with outlook_drafts.write: one item per draft to create; otherwise none (the plan goes to the file).
//@helpers
//@inbox
const O = CFG.outlook_drafts || {};
const t = ibTable($('Drafts Outreach').first().json);
// only for a role still open for outreach: its Pipeline Status is one of draft_statuses (Shortlisted or Applied)
const okSt = (O.draft_statuses || ['Shortlisted', 'Applied']).map(lc);
const pipeSt = new Map(), pipeMk = new Map();
{ let P = null; try { P = $('Drafts Pipeline').first().json; } catch (e) { P = null; }
  for (const r of ibTable(P).rows) { pipeSt.set(String(clean(r.get('ID'))), lc(clean(r.get('Status')))); pipeMk.set(String(clean(r.get('ID'))), clean(r.get('Market'))); } }
const mark = O.mark || 'In Outlook drafts';
const want = [];
for (const r of t.rows) {
  const email = clean(r.get('Email')), draft = String(r.get('Email / InMail (draft)') || '');
  if (lc(clean(r.get('Channel'))) !== 'email' || !/^valid/i.test(clean(r.get('Email Status'))) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
  if (clean(r.get('Date Sent')) || String(r.get('Notes') || '').includes(mark)) continue;
  if (!inFocus(pipeMk.get(String(clean(r.get('Linked Pipeline ID')))) || '')) continue;   // 2 Dec 2026 (Part B): a focused run, that market's rows only
  if (!okSt.includes(pipeSt.get(String(clean(r.get('Linked Pipeline ID')))) || '')) continue;   // Expired, Withdrawn, Rejected, Ghosted, no Pipeline row: none
  const m = draft.match(/^Subject:\s*(.+?)\s*\n\s*\n([\s\S]+)$/);
  if (!m) continue;
  want.push({ name: clean(r.get('Name')), company: clean(r.get('Company')), to: email, subject: m[1].trim(), body: m[2].trim(),
    sheet: t.sheet, notes_address: t.cell(r, 'Notes'), notes: String(r.get('Notes') || '') });
}
const list = want.slice(0, Number(O.max_per_run || 10));
const write = !!O.write && CFG.write_enabled && !CFG.dry_run;
// the request: a draft in the Drafts folder. Never a send call (checked here and in test/check_drafts.mjs)
const url = `${CFG.endpoints.graph}/me/messages`;
if (/\/send/i.test(url)) throw new Error('Outlook drafts: a send URL is never allowed');
const plan = list.map(d => ({ ...d, url, request: { subject: d.subject, body: { contentType: 'Text', content: d.body }, toRecipients: [{ emailAddress: { address: d.to } }] } }));
return [{ json: { preview: { date: CFG.today, run_id: CFG.run_id, write, drafts: plan.map(d => ({ name: d.name, company: d.company, to: d.to, subject: d.subject, body: d.body })) }, create: write ? plan : [] } }];
