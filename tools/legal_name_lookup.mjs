// Legal-name lookup by hand (pm3, 27 Nov 2026): the same step the run takes for a UK company not on the sponsor register by
// its brand. For each "Company|page" pair it reads that one page (the company's home page, imprint or careers page) with
// the agent's honest user agent and polite rules (src/nodes/_careers.js careersGet; a block or sign-in page stops that
// site), finds the legal name in its text (legalNamesFrom in src/nodes/_helpers.js) and matches the register again.
// Usage: node tools/legal_name_lookup.mjs "Company|https://www.example.co.uk/" [...] [--register <csv>] [--json] [--save]
// --save adds each A-rated match to private/sponsor_confirmed.json with its source (an existing entry is never changed).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const flag = k => { const i = args.indexOf(k); if (i >= 0) args.splice(i, 1); return i >= 0; };
const regPath = opt('--register') || path.join(os.homedir(), '.n8n-files/job-agent/sponsor_register.csv');
const asJson = flag('--json'), save = flag('--save');
if (!args.length) { console.error('Usage: node tools/legal_name_lookup.mjs "Company|https://page" [...] [--register csv] [--json] [--save]'); process.exit(2); }
const read = f => fs.readFileSync(path.join(root, 'src/nodes', f), 'utf8');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const today = new Date().toISOString().slice(0, 10);
const $now = { toFormat: () => today, toMillis: () => Date.now() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\nreturn { sponsorIndex, sponsorFind, sponsorLicence, legalNamesFrom, legalOrg, careersGet, CS_BLOCKED };')(n => one(n === 'Config' ? C : {}));
const confPath = path.join(root, 'private/sponsor_confirmed.json');
const confirmed = (() => { try { return JSON.parse(fs.readFileSync(confPath, 'utf8')); } catch (e) { return {}; } })();
const reg = H.sponsorIndex(fs.readFileSync(regPath, 'utf8'));
const get = H.careersGet(async o => {
  const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, redirect: 'follow', signal: AbortSignal.timeout(o.timeout || 20000) });
  return { statusCode: r.status, body: await r.text() };
});
const out = [];
for (const a of args) {
  const [company, url] = a.split('|').map(s => s.trim());
  const row = { company, url, names: [], number: '', register: '', sponsor: '', note: '' };
  const before = H.sponsorFind(company, reg, confirmed, new Set());
  row.before = before.org ? `${before.org.name} (${before.why})` : before.why;
  try {
    const got = H.legalNamesFrom(await get(url, { text: true }));
    row.names = got.names; row.number = got.number;
    const lo = H.legalOrg(reg, got.names);
    if (lo) {
      const lic = H.sponsorLicence(lo.org);
      Object.assign(row, { register: lo.org.name, legal: lo.name, sponsor: lic.ok ? 'Yes' : 'No', note: lic.ok ? `Skilled Worker, A-rated (${lo.org.towns.join(', ')})` : lic.why });
    } else row.note = got.names.length ? 'legal name found, not on the register' : 'no legal name on the page';
  } catch (e) { const m = String(e.message || e); row.note = m.startsWith(H.CS_BLOCKED) ? 'blocked: ' + m.slice(H.CS_BLOCKED.length) : 'error: ' + m.slice(0, 100); }
  out.push(row);
  if (save && row.sponsor === 'Yes' && !Object.keys(confirmed).some(b => b.toLowerCase() === company.toLowerCase()))
    confirmed[company] = { name: row.register, source: `${url} (legal name "${row.legal}"${row.number ? ', company number ' + row.number : ''})`, kind: 'legal name', date: today, by: 'website lookup (tools/legal_name_lookup.mjs)' };
}
if (save) fs.writeFileSync(confPath, JSON.stringify(confirmed, null, 2) + '\n');
if (asJson) console.log(JSON.stringify(out, null, 2));
else for (const r of out) console.log(`${r.company}\n  page: ${r.url}\n  before: ${r.before}\n  legal names: ${r.names.join(' | ') || '-'}${r.number ? ` (company number ${r.number})` : ''}\n  register: ${r.register || '-'}  sponsor: ${r.sponsor || '-'}  ${r.note}\n`);
