// UK SPONSOR CHECK, Companies House step 1 (sponsor-v1): one search per company still waiting (free API, your key).
//  - status: the register name, to read the company's status
//  - brand: the brand name, to find its legal name when the register has none that fits
//@helpers
const m = $('Sponsor Match').first().json;
return (m.ch_requests || []).map(r => ({ json: { ...r, url: CFG.endpoints.companies_house + '/search/companies?items_per_page=' + (r.kind === 'brand' ? 30 : 10) + '&q=' + encodeURIComponent(r.q) } }));
