// UK SPONSOR CHECK, Companies House step 2 (sponsor-v1): the company each search found.
//  - status: the result with the register name in full (Ltd = Limited, U.K. = UK, punctuation ignored); else the one company whose
//    name matches without Ltd, UK, Group and the like. Two such companies ("Ebury Partners UK Ltd", "Ebury Partners Limited") = a miss
//  - brand: a result that is also a licensed register name containing the brand; only when exactly one fits
// One item per search (a miss has no number), so step 3 and the finish keep the same order.
//@helpers
const chTown = x => clean(((x.address || {}).locality) || (String(x.address_snippet || '').split(',').map(s => s.trim()).filter(s => s && !/\d/.test(s)).slice(-1)[0] || ''));
const reqs = $('Build CH Searches').all().map(i => i.json || {});
return $input.all().map((it, i) => {
  const r = reqs[i] || {};
  const j = it.json || {};
  const base = { key: r.key, kind: r.kind, q: r.q, reg_name: r.reg_name || '', company: r.company, brand_key: r.brand_key || '', number: '', title: '', search_status: '', url: '' };
  if (j.error || !Array.isArray(j.items)) return { json: { ...base, failed: clean((j.error && (j.error.message || j.error)) || 'no reply').slice(0, 100) } };
  const active = chRank;   // score-v23: active, then other live states, then closed records (converted-closed, dissolved)
  let hit = null;
  const fullKey = sponsorFullKey;   // score-v16: "U.K." = "UK", Ltd = Limited, punctuation and a leading "The" ignored
  if (r.kind === 'status') {
    const full = j.items.filter(x => fullKey(x.title) === fullKey(r.q)).sort((a, b) => active(a) - active(b));
    const loose = j.items.filter(x => sponsorKey(x.title) === sponsorKey(r.q));
    hit = full[0] || (new Set(loose.map(x => x.company_number)).size === 1 ? loose[0] : null);
  }
  else {
    // score-v23: Companies House first. The live companies whose name is the brand (or starts with it), then the register name
    // with the same full legal name (Ltd = Limited, punctuation ignored), or the same name without Ltd/UK/Group; the town on
    // Companies House (registered office) picks between two register names, and is reported. One register name = the match.
    const k = r.brand_key || sponsorKey(r.q);
    const live = j.items.filter(x => chRank(x) < 2);
    const fits = live.filter(x => { const t = sponsorKey(x.title); return t === k || t.startsWith(k + ' '); });
    const pairs = [];
    for (const x of fits) for (const c of r.cands || []) {
      const full = c.full === sponsorFullKey(x.title), same = c.key === sponsorKey(x.title);
      if (full || same) pairs.push({ x, c, full, town: chTown(x), townOk: !chTown(x) || !(c.towns || []).length || c.towns.some(t => lc(t) === lc(chTown(x))) });
    }
    const one = list => { const names = [...new Set(list.map(p => p.c.name))]; return names.length === 1 ? list[0] : null; };
    const pick = one(pairs.filter(p => p.full && p.townOk)) || one(pairs.filter(p => p.full)) || one(pairs.filter(p => p.townOk)) || one(pairs);
    if (pick) hit = Object.assign(pick.x, { _legal: pick.c.name, _sw: pick.c.sw, _town: pick.town, _town_ok: pick.townOk, _full: pick.full });
    // Batch D: a live company with exactly the brand's name that is not any register name (a namesake may own the brand)
    base.ch_same = fits.some(x => sponsorKey(x.title) === k && !(r.cands || []).some(c => c.full === sponsorFullKey(x.title)));
    base.ch_names = fits.slice(0, 3).map(x => `${x.title}${chTown(x) ? ' (' + chTown(x) + ')' : ''}`);
    base.pairs = [...new Set(pairs.map(p => p.c.name))].slice(0, 3);
  }
  if (!hit) return { json: base };
  const legal = r.kind === 'brand' ? hit._legal || '' : r.q;
  return { json: { ...base, legal, sw: hit._sw || '', town: hit._town || chTown(hit), town_ok: hit._town_ok !== false, full: !!hit._full, number: hit.company_number || '', title: hit.title || '', search_status: hit.company_status || '',
    url: hit.company_number ? CFG.endpoints.companies_house + '/company/' + encodeURIComponent(hit.company_number) : '' } };
});
