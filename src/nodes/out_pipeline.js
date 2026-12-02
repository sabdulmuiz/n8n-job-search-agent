// Pipeline rows for the Add to Pipeline node (none when there is no workbook to write to).
// Job Link and Apply Link are plain URLs, never formulas: Excel copies a formula written into an empty table
// column into every row of it (it did on 7 Nov 2026).
//@helpers
const B = $('Build Run Output').first().json;
const fx = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && !v.startsWith('=') ? fixText(v) : v]));   // score-v32
return B.write ? B.pipeline_rows.map(r => ({ json: { ...fx(r), Company: coName(fixText(r.Company || '')), 'Job Link': clean(unlink(r['Job Link'])), 'Apply Link': clean(unlink(r['Apply Link'])) } })) : [];
