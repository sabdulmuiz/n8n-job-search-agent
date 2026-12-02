// Companies found by discovery, added to Target Companies.
//@helpers
const B = $('Build Run Output').first().json;
const fx = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && !v.startsWith('=') ? fixText(v) : v]));   // score-v32
return B.write ? B.targets_new.map(r => ({ json: { ...fx(r), Company: coName(fixText(r.Company || '')) } })) : [];
