// SOURCES, request lists (Batch C): one item per Apify run or JSearch search that Plan Sources allowed, or one empty item
// (the "Any ...?" check then goes straight on). __KIND__ is apify or jsearch.
//@helpers
const P = $('Plan Sources').first().json.plan || {};
const kind = '__KIND__';
const list = kind === 'apify' ? (P.apify || []).map(a => ({ ...a, url: `${CFG.endpoints.apify}/acts/${a.actor}/run-sync-get-dataset-items?timeout=300&clean=true` }))
  : (P.jsearch || []);
return list.length ? list.map(x => ({ json: x })) : [{ json: { url: '' } }];
