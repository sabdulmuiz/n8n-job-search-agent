// ROLE DETAILS, step 1 (score-v22): the roles Intake chose for scoring (role_first) that still have no description (no page,
// Apify search or JSearch text) and a LinkedIn link go to Apify's LinkedIn details actor, within its budget (Plan Sources)
// and details.max_per_run. One request item, or one with an empty url (the "Any Role Details?" check then goes straight on).
//@helpers
//@sources
const items = $input.all().map(i => i.json || {});
let P = {};
try { P = $('Plan Sources').first().json.plan || {}; } catch (e) { P = {}; }
const AD = (SRC.apify || {}).details || {};
const chosen = items.filter(c => !c.sentinel && !c.rf_reserve).flatMap(c => (c.discovered || []).filter(d => d.role_first));
const need = chosen.filter(d => d.li_link && !srcHasText(d));
const { allow, n } = srcDetailsSlots(P);
const ask = need.slice(0, n);
const info = { chosen: chosen.length, full_before: chosen.filter(srcHasText).length, need: need.length, asked: ask.length,
  budget_usd: Math.round(allow * 1000) / 1000 };
if (!ask.length) return [{ json: { url: '', info } }];
return [{ json: { info, url: `${CFG.endpoints.apify}/acts/${AD.actor}/run-sync-get-dataset-items?timeout=300&clean=true`,
  input: { jobUrls: ask.map(d => `https://www.linkedin.com/jobs/view/${linkedInJobId(d.li_link)}`), maxItems: ask.length, includeCompanyDetails: false, includeDescriptionHtml: false } } }];
