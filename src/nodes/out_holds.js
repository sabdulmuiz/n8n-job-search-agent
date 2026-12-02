// Holds rows, in the Holds table's columns.
//@helpers
const B = $('Build Run Output').first().json;
if (!B.write) return [];
return B.hold_rows.map(h => ({ json: { 'Date': xlDate(h.date), 'Company': fixText(h.company), 'Role': fixText(h.role), 'Stage': h.stage,
  'Reason': fixText(String(h.reason || '')).slice(0, 2000), 'Job Link': h.job_link, 'Domain': h.domain, 'Run ID': h.run_id } }));
