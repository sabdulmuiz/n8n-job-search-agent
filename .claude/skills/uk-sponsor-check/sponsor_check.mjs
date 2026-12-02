// UK sponsor check for one company name, using the agent's own matching (src/nodes/_helpers.js).
// Usage: node .claude/skills/uk-sponsor-check/sponsor_check.mjs "<company>" [--register <csv>] [--json]
// Reads the latest local register copy (~/.n8n-files/job-agent/sponsor_register.csv by default), the confirmed names
// (private/sponsor_confirmed.json) and your shortlist's Tier A names (private/sponsor_shortlist.json), when present.
// Read only: nothing is downloaded, written or looked up online.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const regPath = opt('--register') || path.join(os.homedir(), '.n8n-files/job-agent/sponsor_register.csv');
const asJson = args.includes('--json'); if (asJson) args.splice(args.indexOf('--json'), 1);
const name = args.join(' ').trim();
if (!name) { console.error('Usage: node sponsor_check.mjs "<company>" [--register <csv>] [--json]'); process.exit(2); }
if (!fs.existsSync(regPath)) { console.error(`No register copy at ${regPath}. The agent saves one on each run; or pass --register <csv> (GOV.UK, Register of Licensed Sponsors: Workers).`); process.exit(2); }
const read = f => fs.readFileSync(path.join(root, 'src/nodes', f), 'utf8');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => new Date().toISOString().slice(0, 10), toMillis: () => Date.now() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\nreturn { sponsorIndex, sponsorFind, sponsorLicence };')(n => one(n === 'Config' ? C : {}));
const jsonOr = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); } catch (e) { return d; } };
const confirmed = jsonOr('private/sponsor_confirmed.json', {});
const sl = jsonOr('private/sponsor_shortlist.json', {});
const tierA = new Set((sl.tier_a || []).map(x => String(x).toLowerCase().trim()));
const csv = fs.readFileSync(regPath, 'utf8');
const reg = H.sponsorIndex(csv);
const f = H.sponsorFind(name, reg, confirmed, tierA);
const conf = Object.entries(confirmed).find(([b]) => b.toLowerCase() === (f.variant || name).toLowerCase());
const source = conf && conf[1] && typeof conf[1] === 'object' ? conf[1].source || '' : '';
const lic = f.org ? H.sponsorLicence(f.org) : null;
const out = {
  company: name,
  sponsor: f.org ? (lic.ok ? 'Yes' : 'No') : f.match === 'confirmed' || f.match === 'none' ? 'No' : 'Check',
  register_name: f.org ? f.org.name : '',
  rating: f.org ? (f.org.sw ? `Skilled Worker ${f.org.sw}` : 'no Skilled Worker rating') : '',
  routes: f.org ? f.org.routes : [],
  towns: f.org ? f.org.towns : [],
  matched: `${f.match}: ${f.why}${source ? ' (source: ' + source + ')' : ''}`,
  candidates: f.candidates || [],
  register_file: regPath, register_rows: reg.rows, register_date: fs.statSync(regPath).mtime.toISOString().slice(0, 10)
};
if (asJson) { console.log(JSON.stringify(out, null, 2)); process.exit(0); }
console.log(`Company:       ${out.company}`);
console.log(`Sponsor:       ${out.sponsor}${lic && !lic.ok ? ' (' + lic.why + ')' : ''}`);
if (out.register_name) {
  console.log(`Register name: ${out.register_name}`);
  console.log(`Rating:        ${out.rating}`);
  console.log(`Routes:        ${out.routes.join('; ')}`);
  console.log(`Town:          ${out.towns.join(', ') || 'none listed'}`);
}
console.log(`Matched by:    ${out.matched}`);
if (out.candidates.length) console.log(`Names to confirm: ${out.candidates.join(' | ')}`);
console.log(`Register copy: ${out.register_file} (${out.register_rows} rows, saved ${out.register_date})`);
