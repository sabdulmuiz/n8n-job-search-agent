// DAILY BOARD CHECK, step 3 (B7): saves the Pinpoint and undated careers-site postings this check saw (boards_seen.json in files_dir), so the next
// check knows which are new. Live runs only: a dry run reads the file but never moves it on.
// score-v29: also saves the Browser sites of Target Companies (browser_sites.json) for tomorrow's browser run (tools/browser_reader.mjs).
//@helpers
const dir = clean((CFG.sponsor_check || {}).files_dir).replace(/\/+$/, '');
const bc = $input.first().json || {};
if (!dir || CFG.dry_run) return [];
const file = (name, obj) => ({ json: { path: `${dir}/${name}` }, binary: { data: { data: Buffer.from(JSON.stringify(obj)).toString('base64'), mimeType: 'application/json', fileName: name } } });
const out = [];
if (bc.seen && Object.keys(bc.seen).length) out.push(file('boards_seen.json', bc.seen));
let sites = [];
try {
  const all = ($('Build Board Checks').first().json || {}).careers_sites || [];
  // 21 Nov 2026: the browser fallback lists of job-system rows are read every morning too, so a blocked day still has them
  sites = [...all.filter(r => r.ats === 'browser'), ...all.filter(r => r.ats !== 'browser' && r.fallback).map(r => ({ ...r, ats: 'browser', slug: r.fallback }))];
} catch (e) { sites = []; }
if ((CFG.browser_reader || {}).enabled !== false && sites.length)
  out.push(file('browser_sites.json', sites.map(r => ({ board: r.slug, url: `https://${r.slug}`, companies: r.companies || [] }))));
return out;
