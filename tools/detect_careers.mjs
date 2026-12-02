// Careers-site detector (Batch B). For each company, reads its Careers Page (following redirects) and, when the page
// itself does not show the system, up to three of its job or careers links. Reports the platform and the board ID the
// agent's readers use. Public pages only, an honest User-Agent, one request at a time with a pause; a bot check or a
// block is reported as "blocked" and never worked around.
// Usage: node tools/detect_careers.mjs in.json out.json   (in.json: [{ Company, "Careers Page", "Website Domain" }, ...])
import fs from 'node:fs';
import { detectPlatform, PLATFORM_HOSTS } from './careers_platforms.mjs';

const [inFile, outFile] = process.argv.slice(2);
const UA = 'Mozilla/5.0 (compatible; job-search-agent/1.0; personal job search, reads public careers pages)';
const PAUSE_MS = 800;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url) {
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    return { status: res.status, url: res.url || url, text: text.slice(0, 1500000) };
  } catch (e) { return { status: 0, url, text: '', error: String(e.message || e) }; }
}
const blockedPage = r => [403, 429, 503].includes(r.status) && /cf-chl|just a moment|captcha|access denied|attention required|perimeterx|datadome|incapsula|akamai/i.test(r.text)
  || /<title>\s*(just a moment|attention required|access denied)/i.test(r.text);

function careersLinks(html, base) {
  const out = [], other = [];   // links to another host (a jobs subdomain or a system) are followed first
  const re = /href=["']([^"'#]+)["'][^>]*>([^<]{0,80})/gi; let m;
  while ((m = re.exec(html)) && out.length < 400) {
    let u = m[1].replace(/&amp;/g, '&');
    if (/^(mailto|tel|javascript):/i.test(u)) continue;
    try { u = new URL(u, base).href; } catch { continue; }
    const t = (u + ' ' + m[2]).toLowerCase();
    if (u.split('#')[0] === String(base).split('#')[0]) continue;
    if (PLATFORM_HOSTS.some(h => u.toLowerCase().includes(h))) out.unshift(u);
    else if (/(job|career|vacanc|opening|position|join|work-with-us|search)/.test(t)) (new URL(u).host !== new URL(base).host ? other : out).push(u);
  }
  return [...new Set([...out.filter(u => PLATFORM_HOSTS.some(h => u.toLowerCase().includes(h))), ...other, ...out])];
}

const companies = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const results = [];
for (const c of companies) {
  const company = c.Company, given = String(c['Careers Page'] || '').trim(), domain = String(c['Website Domain'] || '').trim();
  const tries = given ? [given] : domain ? [`https://${domain}/careers`, `https://careers.${domain}`, `https://${domain}/jobs`, `https://jobs.${domain}`, `https://${domain}/en/careers`] : [];
  let found = null, last = null, page = '', blocked = false, checked = [];
  // a link to a known system decides by itself (a Greenhouse board often redirects to the company's own page)
  const byLink = given ? detectPlatform(given, '') : null;
  if (byLink && !/^own site/.test(byLink.platform)) { results.push({ company, careers_page: given, found_page: '', ...byLink, checked: ['link'] }); console.log(`${company} | ${byLink.platform} | ${byLink.board} (link)`); continue; }
  for (const u of tries) {
    const r = await get(u); await sleep(PAUSE_MS); checked.push(`${u} -> ${r.status}`);
    if (blockedPage(r)) { blocked = true; last = r; continue; }
    if (r.status >= 400 || !r.text) { last = r; continue; }
    last = r; page = r.url;
    found = detectPlatform(r.url, r.text);
    if (found && found.platform !== 'own site') break;
    // the page names no system: follow up to three of its job or careers links
    for (const l of careersLinks(r.text, r.url).slice(0, 6)) {
      const r2 = await get(l); await sleep(PAUSE_MS); checked.push(`${l} -> ${r2.status}`);
      if (blockedPage(r2)) { blocked = true; continue; }
      if (r2.status >= 400) continue;
      const f2 = detectPlatform(r2.url, r2.text);
      if (f2 && f2.platform !== 'own site') { found = f2; page = page || r2.url; break; }
      if (f2 && !found) found = f2;
    }
    if (found) break;
  }
  const res = found ? { ...found } : { platform: blocked ? 'blocked' : (last ? 'not found' : 'no careers page'), board: '' };
  if (blocked && (!found || found.platform === 'own site')) res.platform = 'blocked';
  results.push({ company, careers_page: given, found_page: given ? '' : page, ...res, checked });
  console.log(`${company} | ${res.platform} | ${res.board || ''}${!given && page ? ' | found ' + page : ''}`);
}
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
