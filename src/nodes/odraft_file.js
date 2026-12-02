// OUTLOOK DRAFTS (Batch E4): drafts_<date>.json in files_dir: the drafts made (or, in preview, the ones it would make)
//@helpers
const dir = clean((CFG.sponsor_check || {}).files_dir).replace(/\/+$/, '');
const P = ($input.first().json || {}).preview;
if (!dir || !P || CFG.dry_run) return [];
const name = `drafts_${CFG.today}.json`;
return [{ json: { path: dir + '/' + name }, binary: { data: { data: Buffer.from(JSON.stringify(P, null, 1)).toString('base64'), mimeType: 'application/json', fileName: name } } }];
