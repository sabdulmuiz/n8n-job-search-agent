// Reads real careers sites with the agent's own readers (src/nodes/_careers.js), outside n8n. For checking a reader and
// saving test pages. Public pages only, paced, honest User-Agent.
// Usage: node tools/careers_live.mjs <platform> <board> [page] [--details N] [--save dir]
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => new Date().toISOString().slice(0, 10), toMillis: () => Date.now(), toISO: () => new Date().toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\n' + read('_careers.js') + '\nreturn { readCareers, careersGet, careersSiteOf, titleTrack, CFG };')(n => one(n === 'Config' ? C : {}));
const args = process.argv.slice(2);
const flag = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const details = Number(flag('--details') || 3), save = flag('--save'), pages = flag('--pages');
if (pages) C.careers_sites.max_pages = Number(pages);
C.careers_sites.pause_ms = 600;
const [platform, board, page] = args;
let n = 0;
const raw = async o => {
  const res = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body ? JSON.stringify(o.body) : undefined, redirect: 'follow', signal: AbortSignal.timeout(o.timeout || 20000) });
  const text = await res.text();
  if (save) { fs.mkdirSync(save, { recursive: true }); fs.writeFileSync(`${save}/${String(++n).padStart(2, '0')}_${o.method || 'GET'}.txt`, `${o.url}\n${o.body ? JSON.stringify(o.body) : ''}\n${text}`); }
  let body = text; try { if (/json/.test(res.headers.get('content-type') || '')) body = JSON.parse(text); } catch (e) {}
  return { statusCode: res.status, body };
};
const get = H.careersGet(raw);
const tracks = Object.keys(C.tracks);
const t0 = Date.now();
const r = await H.readCareers(H.careersSiteOf(platform, board, page || '') || { platform, board, page }, get, { want: p => !!H.titleTrack(p.title || p.link_words || '', tracks, ''), max_details: details });
console.log(r.status, r.note, `| ${get.stats.requests} requests, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const p of r.postings.slice(0, 400).filter(p => p.detail_read).concat(r.postings.slice(0, 6)))
  console.log(`${p.detail_read ? '*' : ' '} ${p.id} | ${p.title || p.link_words} | ${p.location} | ${p.posted_ms ? new Date(p.posted_ms).toISOString().slice(0, 10) : '-'} (${p.date_source}) | ${String(p.description || '').length} | ${p.url}`);
