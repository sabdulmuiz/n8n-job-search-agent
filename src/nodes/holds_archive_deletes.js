// Holds hygiene (score-v23), weekly archive, step 2: the CSV was saved (Save Holds Archive), so the archived rows are deleted,
// one block per request, bottom-up (Delete Old Holds sends them one at a time, in this order). A failed save = no deletes.
const S = $input.first().json || {};
if (S.error) return [];
const A = $('Holds Archive').first().json;
return A.blocks.map(b => ({ json: { sheet: A.sheet, address: `${A.c1}${b.top}:${A.c2}${b.bottom}` } }));
