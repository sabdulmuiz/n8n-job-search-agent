// INBOX, step 5 (Batch E3): inbox_<date>.json in files_dir: what was matched, not matched and changed (or would change, in preview)
//@helpers
const dir = clean((CFG.sponsor_check || {}).files_dir).replace(/\/+$/, '');
const S = ($input.first().json || {}).summary;
if (!dir || !S || CFG.dry_run) return [];
const name = `inbox_${CFG.today}.json`;
return [{ json: { path: dir + '/' + name }, binary: { data: { data: Buffer.from(JSON.stringify(S, null, 1)).toString('base64'), mimeType: 'application/json', fileName: name } } }];
