// UK SPONSOR CHECK, the register copy (sponsor-v1): today's download replaces the saved copy in files_dir when it looks
// complete (the right columns and at least min_rows rows) and is newer than the saved one. Otherwise nothing is written,
// and the last good copy stays. Items out: files to save (path + binary), or none.
//@helpers
const SC = CFG.sponsor_check || {};
const dir = clean(SC.files_dir).replace(/\/+$/, '');
if (!dir) return [];
const items = $input.all();
let dl = null, savedMeta = null;
for (let i = 0; i < items.length; i++) {
  const b = (items[i].binary || {}).data;
  if (!b) continue;
  const name = String(b.fileName || '').split('/').pop();
  if (name === 'sponsor_register.json') { try { savedMeta = JSON.parse((await this.helpers.getBinaryDataBuffer(i, 'data')).toString('utf8')); } catch (e) {} continue; }
  if (/^sponsor_/.test(name)) continue;
  dl = { i, name };
}
if (!dl) return [];
const info = (() => { try { return $('Sponsor Register Info').first().json || {}; } catch (e) { return {}; } })();
const buf = await this.helpers.getBinaryDataBuffer(dl.i, 'data');
const text = buf.toString('utf8');
const head = lc(text.slice(0, 200));
const rows = (text.match(/\n/g) || []).length;
const date = (dl.name.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || String(info.public_updated_at || '').slice(0, 10);
if (!/organisation name/.test(head) || !/route/.test(head) || rows < (SC.min_rows || 50000)) return [];
if (savedMeta && savedMeta.date && savedMeta.date >= date) return [];   // the saved copy is as new
const meta = { date, url: dl.name, rows, saved: CFG.started };
return [
  { json: { path: dir + '/sponsor_register.csv' }, binary: { data: { ...items[dl.i].binary.data, fileName: 'sponsor_register.csv' } } },
  { json: { path: dir + '/sponsor_register.json' }, binary: { data: { data: Buffer.from(JSON.stringify(meta)).toString('base64'), mimeType: 'application/json', fileName: 'sponsor_register.json' } } }
];
