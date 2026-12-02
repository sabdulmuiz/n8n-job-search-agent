// Alumni (C3), step 3: the rows for __TABLE__ (none = no item, so nothing is written).
//@helpers
const A = $('Alumni Rows').first().json;
if ('__TABLE__' === 'outreach') return (A.outreach || []).map(r => ({ json: r }));
return (A.holds || []).map(h => ({ json: { 'Date': xlDate(h.date), 'Company': h.company, 'Role': h.role, 'Stage': h.stage,
  'Reason': String(h.reason || '').slice(0, 2000), 'Job Link': h.job_link, 'Domain': h.domain, 'Run ID': h.run_id } }));
