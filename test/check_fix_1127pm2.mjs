// Checks the 27 Nov 2026 pm2 fix request outside n8n: "Fit set by me" (B4), GRC and compliance titles at a consulting target
// (B3), a pick whose company's own board could not be read (A2), and the nodes that must honour them.
// Usage: node test/check_fix_1127pm2.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-27', toMillis: () => Date.parse('2026-11-27T02:43:00Z') };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\nreturn { fitSetByMe, consultingSkip, pickWhy, xlDate };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// B4: "Fit set by me"
ok(H.fitSetByMe('Tools named: SQL.\nFit set by me 27 Nov') && H.fitSetByMe('fit SET by me') && !H.fitSetByMe('Fit set by agent') && !H.fitSetByMe(''), '"Fit set by me" found anywhere in Notes, any case');
ok(/fitSetByMe\(cellOf\(r, 'Notes'\)\)\) continue/.test(read('pick_rescore_rows.js')), 'pick re-score leaves a "Fit set by me" row alone');
ok(/gone\.has\(id\) \|\| fitSetByMe\(cellOf\(r, 'Notes'\)\)/.test(read('build_run_output.js')) && /!fitSetByMe\(o\.notes\)/.test(read('build_run_output.js')), 'no fit update and no re-scored rank for a "Fit set by me" row');
ok(/fitSetByMe\(values\[i\]\[cNo\]\)\) continue/.test(read('expired_updates.js')), 'the cell write checks the marker again as the cell is now');

// B3: GRC at a consulting target
for (const t of ['GRC Technology Consultant', 'Governance, Risk and Compliance Analyst', 'Risk and Compliance Consultant']) ok(H.consultingSkip(t, 'Consulting'), `consulting target: "${t}" gets no track`);
ok(!H.consultingSkip('GRC Technology Consultant', 'Software') && !H.consultingSkip('Data Analytics Consultant', 'Consulting'), 'not at a consulting target, or a data title: kept');
const today = H.xlDate('2026-11-27');
const base = { status: 'Shortlisted', applied: '', tier: 'A', fit: 93, posted: today, added: today, market: 'UAE', sponsor: '', has_text: true, role: 'GRC Technology Consultant' };
ok(H.pickWhy({ ...base, sector: 'Consulting' }, today) === 'consulting skip' && H.pickWhy({ ...base, sector: 'Software' }, today) === '', 'a GRC title at a consulting target is never a pick');

// A2: a pick whose company's own board could not be read loses its mark
ok(H.pickWhy({ ...base, role: 'GTM Engineer', board_unread: true }, today) === 'board unread' && H.pickWhy({ ...base, role: 'GTM Engineer' }, today) === '', 'board could not be read today: not a pick');
const bc = read('board_check.js');
ok(/normRole\(p\.title\) === want/.test(bc) && /by its exact title/.test(bc) && /BOARD_ATS/.test(bc), 'board check: a pick not listed by its exact title on its own board is Expired with a Notes line (job boards only)');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
