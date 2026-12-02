// Holds hygiene (score-v23), weekly archive, step 1. Runs after Update Holds (n8n runs the upper branch first), on the
// table's range read by Holds Range. Rows older than holds_archive.keep_days go to a CSV in files_dir first (holds_archive_<date>_<run>.csv); the deletes
// (one contiguous block per request, bottom-up, so the rows above keep their numbers) follow only once the file is saved.
// Kept: keep_stages rows and alumni rows up to alumni_days. No old rows = no item.
//@helpers
if (!($('Holds Rows to Update').first().json || {}).archive) return [];
const HA = CFG.holds_archive || {};
const R = $('Holds Range').first().json || {};
const values = R.values || [];
const m = String(R.address || '').match(/^(.*)!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/);
if (!m || values.length < 2) return [];
const sheet = m[1].replace(/^'(.*)'$/, '$1').replace(/''/g, "'"), c1 = m[2], c2 = m[4], row0 = Number(m[3]);
const head = values[0].map(h => lc(clean(h)));
const cDate = head.indexOf('date'), cStage = head.indexOf('stage');
if (cDate < 0 || cStage < 0) return [];
const today = xlDate(CFG.today), keepDays = Number(HA.keep_days || 14), alumniDays = Number(HA.alumni_days || 30);
const keepStages = (HA.keep_stages || ['auto-fill', 'runs']).map(lc);
const keep = r => {
  const st = lc(clean(r[cStage])), d = Number(r[cDate]);
  if (!Number.isFinite(d) || d <= 0 || keepStages.includes(st)) return true;
  return today - Math.floor(d) <= (st === 'alumni' ? alumniDays : keepDays);
};
const old = values.slice(1).map((r, i) => ({ r, row: row0 + 1 + i })).filter(x => !keep(x.r)).slice(0, Number(HA.max_rows || 1000));
if (!old.length) return [];
const blocks = [];
for (const x of old.slice().reverse()) { const b = blocks[blocks.length - 1]; if (b && b.top === x.row + 1) b.top = x.row; else blocks.push({ top: x.row, bottom: x.row }); }
const csv = v => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const day = n => new Date((Math.floor(Number(n)) - 25569) * 864e5).toISOString().slice(0, 10);
const text = [values[0], ...old.map(x => x.r.map((v, i) => i === cDate ? day(v) : v))].map(r => r.map(csv).join(',')).join('\n') + '\n';
const dir = clean((CFG.sponsor_check || {}).files_dir).replace(/\/+$/, '');
const fileName = `holds_archive_${CFG.today}_${String(CFG.run_id).replace(/[^\w-]/g, '')}.csv`;
const dates = old.map(x => Math.floor(Number(x.r[cDate]))).sort((a, b) => a - b);
return [{ json: { path: `${dir}/${fileName}`, sheet, c1, c2, blocks, rows: old.length, oldest: day(dates[0]), newest: day(dates[dates.length - 1]) },
  binary: { data: { data: Buffer.from(text).toString('base64'), mimeType: 'text/csv', fileName } } }];
