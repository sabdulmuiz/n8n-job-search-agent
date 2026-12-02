// OUTLOOK DRAFTS, step 3 (Batch E4): each draft Outlook created (it answers with the new message's id and isDraft true) gets
// its Outreach Notes line "In Outlook drafts <date>". A failed one is left for the next run.
//@helpers
const O = CFG.outlook_drafts || {};
const asked = $('Outlook Draft Items').all().map(i => i.json);
const got = $input.all().map(i => i.json || {});
const out = [];
asked.forEach((d, k) => {
  const r = got[k] || {};
  if (!r.id || r.isDraft !== true) return;
  const line = `${O.mark || 'In Outlook drafts'} ${CFG.today}`;
  out.push({ json: { sheet: d.sheet, address: d.notes_address, values: [[clean(d.notes) ? d.notes + '\n' + line : line]] } });
});
return out;
