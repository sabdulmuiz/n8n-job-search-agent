// 27 Nov 2026 (run guard fix): the Runs table, read through Graph with a time limit (Read Runs (Graph)), as rows keyed by column,
// like the Excel node's table rows (raw values: dates are Excel day numbers). If it could not be read, one item { read_failed }.
//@helpers
const j = ($input.first() || {}).json || {};
const vals = Array.isArray(j.values) ? j.values : null;
if (!vals || !vals.length) return [{ json: { read_failed: true, why: clean((j.error && (j.error.message || j.error)) || 'no reply').slice(0, 120) } }];
const head = vals[0].map(h => String(h));
const rows = vals.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
return rows.length ? rows.map(r => ({ json: r })) : [{ json: {} }];
