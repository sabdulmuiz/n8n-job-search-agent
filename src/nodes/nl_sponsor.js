// NL SPONSOR CHECK (score-v42, 3 Dec 2026). Reads today's IND register page (NL Register Fetch) or the last good copy
// (nl_register.html in files_dir), and decides each Netherlands company: Yes (on the register: confirmed, exact or same-brand
// name), No (not on it) or Check (several or loose names). Intake passes the result on with each company (nl_sponsor), so
// Filter Postings, the role-first check and Score & Gates (fitAdjust) all read the same answer. Items out: one, with the
// register's names (Intake matches source and discovered companies itself), and the file to save when the page changed.
//@helpers
const NC = CFG.nl_sponsor || {};
const dir = clean((CFG.sponsor_check || {}).files_dir).replace(/\/+$/, '');
let savedHtml = '', savedMeta = null;
const items = $input.all();
for (let i = 0; i < items.length; i++) {
  const b = (items[i].binary || {}).data;
  if (!b) continue;
  const name = String(b.fileName || '').split('/').pop();
  let txt = ''; try { txt = (await this.helpers.getBinaryDataBuffer(i, 'data')).toString('utf8'); } catch (e) { continue; }
  if (name === 'nl_register.html') savedHtml = txt;
  if (name === 'nl_register.json') { try { savedMeta = JSON.parse(txt); } catch (e) {} }
}
let page = '', fetchErr = '';
try { const r = $('NL Register Fetch').first().json || {}; page = typeof r.data === 'string' ? r.data : ''; if (r.error) fetchErr = clean(r.error.message || r.error).slice(0, 80); } catch (e) {}
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const isoOf = d => { const m = String(d || '').match(/^(\d{1,2}) ([A-Za-z]+) (\d{4})$/); return m && MONTHS[lc(m[2])] ? `${m[3]}-${String(MONTHS[lc(m[2])]).padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
let reg = { orgs: new Map(), index: new Map(), rows: 0, date: '' }, source = 'none', html = '';
if (NC.enabled && page) { const r = nlIndex(page); if (r.rows >= (NC.min_rows || 5000)) { reg = r; source = 'downloaded'; html = page; } }
if (source === 'none' && savedHtml) { const r = nlIndex(savedHtml); if (r.rows) { reg = r; source = 'saved copy'; } }
const date = isoOf(reg.date) || (source === 'saved copy' && savedMeta ? savedMeta.date || '' : '');
const dayMs = d => /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) : NaN;
// age: how long since the copy was read from IND (the register itself is updated monthly)
const readOn = source === 'downloaded' ? CFG.today : (savedMeta && savedMeta.saved_day) || '';
const age = Number.isFinite(dayMs(readOn)) ? Math.round((dayMs(CFG.today) - dayMs(readOn)) / 86400000) : null;
const register = { source, date, rows: reg.rows, read_on: readOn, age_days: age, stale: !NC.enabled ? false : source === 'none' || age == null || age > (NC.max_age_days || 7),
  note: source === 'downloaded' ? '' : page ? 'the page looked incomplete' : `the page could not be read${fetchErr ? ' (' + fetchErr + ')' : ''}` };
// every Netherlands company in Target Companies and Pipeline
const by_company = {};
if (reg.rows) {
  const add = (name, market) => { if (normMarket(market) !== (NC.market || 'Netherlands')) return; const n = normName(name); if (n && !by_company[n]) by_company[n] = { company: clean(name), ...nlFind(name, reg, NC.confirmed || {}) }; };
  for (const r of readRows('Read Target Companies')) add(cellOf(r, 'Company'), cellOf(r, 'Market'));
  for (const r of readRows('Read Pipeline')) add(cellOf(r, 'Company'), cellOf(r, 'Market'));
}
const names = reg.rows ? [...reg.orgs.values()].map(o => o.name) : [];
const out = { nl_register: register, nl_by_company: by_company, nl_names: names };
const changed = source === 'downloaded' && dir && (!savedMeta || savedMeta.date !== date || !savedHtml);
if (changed) {
  const meta = { date, rows: reg.rows, saved_day: CFG.today, saved: CFG.started };
  return [
    { json: { ...out, path: dir + '/nl_register.html' }, binary: { data: { data: Buffer.from(html).toString('base64'), mimeType: 'text/html', fileName: 'nl_register.html' } } },
    { json: { path: dir + '/nl_register.json' }, binary: { data: { data: Buffer.from(JSON.stringify(meta)).toString('base64'), mimeType: 'application/json', fileName: 'nl_register.json' } } }
  ];
}
// the page did not change: the saved meta's "read on" day still moves forward (a tiny file)
if (source === 'downloaded' && dir && savedMeta && savedMeta.saved_day !== CFG.today) {
  return [{ json: { ...out, path: dir + '/nl_register.json' }, binary: { data: { data: Buffer.from(JSON.stringify({ ...savedMeta, saved_day: CFG.today })).toString('base64'), mimeType: 'application/json', fileName: 'nl_register.json' } } }];
}
return [{ json: out }];
