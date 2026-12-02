// Outreach rows (one per drafted contact) for the Add to Outreach node. LinkedIn Profile is a plain URL, never a
// formula (Excel copies a formula in an empty table column into every row).
//@helpers
const B = $('Build Run Output').first().json;
const fx = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && !v.startsWith('=') ? fixText(v) : v]));   // score-v32
const rows = B.outreach_rows.map(r => ({ ...fx(r), 'LinkedIn Profile': clean(unlink(r['LinkedIn Profile'])) }));
return B.write ? rows.map(r => ({ json: r })) : [];
