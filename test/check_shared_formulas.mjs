// Checks tools/check_workbook.mjs rebuilds Excel's shared (filled-down) formulas: relative references move, $ parts,
// quoted text, function names and table references stay. Usage: node test/check_shared_formulas.mjs
import fs from 'node:fs';
const s = fs.readFileSync(new URL('../tools/check_workbook.mjs', import.meta.url), 'utf8');
const colNum = c => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const body = s.slice(s.indexOf('const colName'), s.indexOf("join('');\n};") + 12);
const shift = new Function('colNum', body + '; return shiftFormula;')(colNum);
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
ok(shift('IF(X4="","",HYPERLINK(X4,"Open profile"))', 'E4', 'E103') === 'IF(X103="","",HYPERLINK(X103,"Open profile"))', 'a filled-down HYPERLINK row moves its row');
ok(shift('SUM($A$1:B2)+LOG10(C3)+Other!D4+T[Col]+"A1"', 'A1', 'B3') === 'SUM($A$1:C4)+LOG10(D5)+Other!E6+T[Col]+"A1"', '$ parts, function names, table references and quoted text stay; other sheets move');
ok(shift('IF(AK4="","",HYPERLINK(AK4,"Find alumni"))', 'R4', 'R10') === 'IF(AK10="","",HYPERLINK(AK10,"Find alumni"))', 'two-letter columns');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
