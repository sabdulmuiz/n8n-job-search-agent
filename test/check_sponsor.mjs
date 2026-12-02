// Checks the UK sponsor check's matching rules (sponsor-v1) outside n8n, on a small fictional register.
// Usage: node test/check_sponsor.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-12', toMillis: () => Date.now() };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\nreturn { sponsorKey, sponsorIndex, sponsorFind, sponsorLicence, sponsorFullKey, CH_BAD, sponsorSameBrand, sponsorVariants, legalNamesFrom, legalOrg };')(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const csv = ['Organisation Name,Town/City,County,Type & Rating,Route',
  'Northgate Data Limited,London,,Worker (A rating),Skilled Worker',
  'Autotrader Limited,Manchester,,Worker (A rating),Skilled Worker',
  'Digital Pebblebox Limited,London,,Worker (A rating),Skilled Worker',
  'Cobalt Payments Ltd,London,,Worker (A rating),Skilled Worker', 'Cobalt Payments Europe Ltd,London,,Worker (A rating),Skilled Worker',
  'Riverside Bank PLC,Leeds,,Worker (B rating),Skilled Worker',
  'Harbour Studio Ltd,Bristol,,Worker (A rating),Global Business Mobility: Senior or Specialist Worker',
  'Lantern Group Holdings Ltd,London,,Worker (A (Premium)),Skilled Worker',
  '"Quay Holdings Ltd t/a Quayside Analytics",Leeds,,Worker (A rating),Skilled Worker',
  'WIDGETRY,Leeds,,Worker (A rating),Tier 2 Ministers of Religion', 'Widgetry Payments Limited,London,,Worker (A rating),Skilled Worker',
  'Twin Name Ltd,London,,Worker (A rating),Skilled Worker', 'TWIN NAME LIMITED,Leeds,,Worker (A rating),Skilled Worker'].join('\r\n');
const reg = H.sponsorIndex(csv);
const find = (b, conf = {}, tierA = new Set()) => H.sponsorFind(b, reg, conf, tierA);
const lic = b => { const f = find(b); return f.org ? H.sponsorLicence(f.org) : null; };
ok(reg.rows === 13, 'register read: one row per route');
ok(H.sponsorKey('Northgate Data Limited') === 'northgate data' && H.sponsorKey('Lantern Group Holdings Ltd') === 'lantern' && H.sponsorKey('Smith & Co (UK) PLC') === 'smith and co',
  'names compared without Ltd, Limited, PLC, UK, Group, Holdings, punctuation; "&" is "and"');
ok(find('Northgate Data').match === 'exact' && lic('Northgate Data').ok, 'exact name, Skilled Worker, A-rated: licensed');
ok(find('Auto Trader').org && find('Auto Trader').org.name === 'Autotrader Limited', 'the same letters without spaces match ("Auto Trader" = "Autotrader Limited")');
ok(find('Pebblebox').match === 'contains' && find('Pebblebox').candidates[0] === 'Digital Pebblebox Limited', 'a licensed name containing the brand as a word: Check, with the name to confirm');
ok(find('Cobalt').match === 'loose' && find('Cobalt').candidates.length === 2, 'several names start with the brand: Check, with the candidates');
ok(find('Riverside Bank').org && !lic('Riverside Bank').ok && /B-rated/.test(lic('Riverside Bank').why), 'B-rated: not licensed for new hires');
ok(find('Harbour Studio').org && !lic('Harbour Studio').ok, 'another route only (no Skilled Worker): not licensed');
ok(lic('Lantern').ok, 'A (Premium) counts as A');
ok(find('Quayside Analytics').org && find('Quay').org && find('Quay').org.name === find('Quayside Analytics').org.name, '"t/a" names found by either part');
ok(find('Twin Name').match === 'several' && find('Twin Name', {}, new Set(['twin name ltd'])).org.name === 'Twin Name Ltd', 'two register names with the same key: Check, unless one is on your Tier A list');
ok(find('Pebblebox', { Pebblebox: 'Digital Pebblebox Limited' }).match === 'confirmed' && find('Pebblebox', { Pebblebox: 'Digital Pebblebox Limited' }).org.name === 'Digital Pebblebox Limited', 'a confirmed brand -> legal name is used as is');
ok(find('Pebblebox', { Pebblebox: '' }).match === 'confirmed' && !find('Pebblebox', { Pebblebox: '' }).org, 'confirmed as not a sponsor (empty legal name): No');
ok(find('Widgetry', {}, new Set(['widgetry payments limited'])).org.name === 'Widgetry Payments Limited' && find('Widgetry').match !== 'tier A',
  'a Tier A name that starts with the brand wins over an exact name that is someone else ("Wise" = Wise Payments Limited)');
ok(find('Unknown Widgets').match === 'none', 'not on the register: No');
ok(['liquidation', 'administration', 'voluntary-arrangement', 'active proposal-to-strike-off'].every(s => H.CH_BAD.test(s)) && !H.CH_BAD.test('active'),
  'Companies House: liquidation, administration, voluntary arrangement and proposal to strike off mean No');

// score-v16: a confirmed name spelled differently from the register (Ltd/Limited, "t/a", commas, "The") still matches
{ const csv2 = ['Organisation Name,Town/City,County,Type & Rating,Route',
    'Ferncastle Collective Limited t/a Brightwatch,Brighton,,Worker (A rating),Skilled Worker',
    'Northcard UK Management Services LTD,London,,Worker (A rating),Skilled Worker',
    '"The Kingsway Mutual Insurance Society, Limited",Macclesfield,,Worker (A rating),Skilled Worker'].join('\r\n');
  const reg2 = H.sponsorIndex(csv2);
  const f = (b, n) => H.sponsorFind(b, reg2, { [b]: n }, new Set());
  const a = f('Brightwatch', 'Ferncastle Collective Limited'), b = f('Northcard', 'Northcard UK Management Services Limited'),
    c = f('Kingsway', 'The Kingsway Mutual Insurance Society Limited'), d = f('Kingsway', 'Kingsway Mutual Assurance Limited');
  ok(a.org && b.org && c.org && H.sponsorLicence(a.org).ok && H.sponsorLicence(b.org).ok && H.sponsorLicence(c.org).ok && !d.org && /is not on the register/.test(d.why),
    'confirmed names: Ltd = Limited, a trading name ("t/a ..."), commas and a leading "The" are ignored; a different name still misses');
  ok(H.sponsorFullKey('MERIDIAN U.K. LIMITED') === H.sponsorFullKey('Meridian UK Ltd') && H.sponsorFullKey('Lumen Advisory U.K. Limited') === H.sponsorFullKey('Lumen Advisory UK Limited')
    && H.sponsorFullKey('Meridian U.K. Holding Limited') !== H.sponsorFullKey('Meridian UK Ltd'),
    'Companies House full names: "U.K." = "UK" and Ltd = Limited, other words still count');
}

// score-v16: Companies House step 2 reads "U.K." as "UK", and a register name searched under its Companies House name (ch_names)
{ const pick = read('sponsor_ch_pick.js').replace('//@helpers', read('_helpers.js'));
  const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
  const run = (reqs, replies) => new Function('$', '$input', pick)(n => n === 'Config' ? one(C) : items(reqs), items(replies)).map(i => i.json);
  const co = (title, number, status = 'active') => ({ title, company_number: number, company_status: status });
  const [g, b] = run([{ key: 'ferngold', kind: 'status', q: 'Ferngold UK Ltd', company: 'Ferngold' }, { key: 'big blue', kind: 'status', q: 'Big Blue United Kingdom Limited', reg_name: 'Big Blue UK Ltd', company: 'Big Blue' }],
    [{ items: [co('FERNGOLD U.K. LIMITED', '01'), co('FERNGOLD U.K. HOLDING LIMITED', '02'), co('FERNGOLD LIMITED', '03')] },
     { items: [co('BIG BLUE UK HEALTHCARE TRUSTEE LIMITED', '10'), co('BIG BLUE UNITED KINGDOM LIMITED', '11'), co('BIG BLUE UNITED KINGDOM HOLDINGS LIMITED', '12')] }]);
  ok(g.number === '01' && b.number === '11' && b.reg_name === 'Big Blue UK Ltd',
    'Companies House: "Ferngold U.K. Limited" is the exact match for "Ferngold UK Ltd"; a Companies House name from ch_names finds its company and keeps the register name');
}

// Batch D (27 Nov 2026 pm2): better matching
{
  const csv2 = ['Organisation Name,Town/City,County,Type & Rating,Route',
    'Molnlycke Healthcare,Milton Keynes,,Worker (A rating),Skilled Worker',
    'Ostrava International UK Limited,London,,Worker (A rating),Skilled Worker',
    'CHECKBOX LTD,London,,Worker (A rating),Skilled Worker',
    'Kestrel Payments UK Ltd,London,,Worker (A rating),Skilled Worker', 'Kestrel Partners,London,,Worker (A rating),Skilled Worker', 'KESTREL CONSULTING LIMITED,Horley,,Worker (A rating),Skilled Worker',
    'Fernhill (UK) Ltd,Hayes,,Worker (A rating),Skilled Worker',
    'Brightloop (UK) Ltd,Leeds,,Worker (A rating),Skilled Worker',
    'Tallow Labs UK Ltd,London,,Worker (A rating),Skilled Worker', 'Tallow Labs Two Ltd,London,,Worker (A rating),Skilled Worker',
    'Formaplane UK Limited,London,,Worker (A rating),Skilled Worker',
    'Quietbrook Bakery Ltd,Leeds,,Worker (A rating),Skilled Worker'].join('\n');
  const r2 = H.sponsorIndex(csv2);
  const f2 = (b, conf = {}) => H.sponsorFind(b, r2, conf, new Set());
  ok(H.sponsorKey('Mölnlycke') === 'molnlycke' && f2('Mölnlycke Health Care').org && f2('Mölnlycke Health Care').org.name === 'Molnlycke Healthcare', 'accents ignored and "Health Care" = "Healthcare"');
  ok(H.sponsorKey('Ostrava International UK Limited') === 'ostrava' && f2('Ostrava').match === 'exact', '"International" is a legal word ("Ostrava International UK Limited" = "Ostrava")');
  ok(f2('Checkbox.com').org && f2('Checkbox.com').org.name === 'CHECKBOX LTD', 'a ".com" brand is found by its name without it');
  ok(f2('Fernhill EMEA').org && f2('Fernhill Switzerland').org && f2('Brightloop (Leeds office)').org, 'a region at the end and a bracket are dropped from the brand');
  ok(f2('Kestrel').match === 'same brand' && f2('Kestrel').org.name === 'Kestrel Payments UK Ltd', 'parent / same-brand UK entity: the brand plus only company words ("Payments UK") is its UK company; "Partners" and "Consulting" firms are not');
  ok(f2('Tallow').match === 'same brand' && f2('Tallow').org.name === 'Tallow Labs UK Ltd', 'two names start with the brand and only one is a same-brand name ("Two" is not a company word): that one');
  ok(f2('Widget by Fernhill').org && f2('Widget by Fernhill').org.name === 'Fernhill (UK) Ltd', '"<product> by <parent>": the parent is tried');
  ok(f2('Airplane', { Airplane: { name: 'Formaplane UK Limited', source: 'terms of service', kind: 'legal name' } }).org.name === 'Formaplane UK Limited', 'trading name -> legal name from the confirmed file (object form with its source)');
  ok(f2('Quietbrook Analytics').match === 'none' && !f2('Quietbrook Analytics').org, 'a company that is not on the register is still not a sponsor (held)');
  ok(f2('Quietbrook').match === 'loose' && !f2('Quietbrook').org, 'a register name with other words (Bakery) is not the brand: Check, not Yes');
  ok(H.sponsorSameBrand('kestrel', 'kestrel payments') && !H.sponsorSameBrand('kestrel', 'kestrel partners') && !H.sponsorSameBrand('ben', 'ben ahmed export and import'), 'same-brand test for the town tiebreak');
}
// pm3 (27 Nov 2026): the legal name from a company's own web page, then the register by that name
{
  const csv3 = ['Organisation Name,Town/City,County,Type & Rating,Route',
    'Bramble Retail PLC,Leeds,,Worker (A rating),Skilled Worker',
    'Brightloop (UK) Limited,Leeds,,Worker (A rating),Skilled Worker',
    'Heronsgate Foods Limited,York,,Worker (B rating),Skilled Worker'].join('\n');
  const r3 = H.sponsorIndex(csv3);
  const L = h => H.legalNamesFrom(h);
  ok(L('<footer><a>Privacy Policy</a> <a>Cookie Policy</a> © 2026 Acme Widgets Ltd. All rights reserved.</footer>').names[0] === 'Acme Widgets Ltd.', 'footer copyright line gives the legal name (link words before it dropped)');
  const a = L('<p>Northgate Data Limited is a company registered in England and Wales with company number 01234567.</p>');
  ok(a.names[0] === 'Northgate Data Limited' && a.number === '01234567', '"X Limited is a company registered in England and Wales" with its company number');
  ok(L('<p>Registered in England and Wales as Brightloop (UK) Limited, Company No. 07654321.</p>').names[0] === 'Brightloop (UK) Limited', '"Registered in England and Wales as X (UK) Limited"');
  ok(L('<p>Shopfront is a trading name of Bramble Retail PLC.</p>').names[0] === 'Bramble Retail PLC', '"a trading name of X PLC"');
  ok(L('<script>var x="(c) 2026 Fake Script Ltd"</script><p>Welcome to our shop</p>').names.length === 0, 'script text and a page with no legal name give nothing');
  ok(H.legalOrg(r3, ['Shopfront Ltd', 'Bramble Retail PLC']).org.name === 'Bramble Retail PLC', 'the register is matched again by the legal name found (the first one that matches)');
  ok(H.legalOrg(r3, ['Brightloop (UK) Limited']).org.name === 'Brightloop (UK) Limited' && !H.legalOrg(r3, ['Shopfront Ltd']), 'a full legal name matches; a legal name not on the register stays unmatched (still held)');
  ok(H.sponsorLicence(H.legalOrg(r3, ['Heronsgate Foods Limited']).org).ok === false, 'a B-rated legal name is still No');
  const sm = read('sponsor_match.js');
  ok(/legal_lookup/.test(sm) && /legalStats\.read < \(LL\.max_per_run/.test(sm) && /careersGet\(/.test(sm) && /CS_BLOCKED/.test(sm), 'the run reads at most max_per_run pages through the careers reader\'s polite fetch and records a block');
  ok(/legalFresh\(cl\)/.test(sm) && /cache\.legal\[n\] = cl/.test(sm), 'each company is read once (cached, read again only after recheck_days)');
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
