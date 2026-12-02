// UK SPONSOR CHECK, matching (sponsor-v1). Reads today's register download (or the last good copy in files_dir), your
// shortlist (Tier A names and its Companies House results) and the Companies House cache, then finds every company on the
// register: Target Companies (all, so a UK role at any of them can be checked), Pipeline and Outreach rows in a sponsor
// market, and the companies discovery found in one.
//   Yes   = Skilled Worker route, A-rated, and Companies House shows it active (your shortlist's Step 4 Pass, or the API)
//   No    = not on the register, B-rated, another route only, or Companies House shows liquidation, administration,
//           a voluntary arrangement or a proposal to strike off (or you confirmed it is not a sponsor)
//   Check = several possible register names, or the company status is not known yet (no Companies House key)
// Companies still waiting for Companies House get a lookup (ch_requests) when the API is on.
//@helpers
//@careers
const SC = CFG.sponsor_check || {};
const CH = SC.companies_house || {};
const items = $input.all();
const files = {};
let dl = null;
for (let i = 0; i < items.length; i++) {
  const b = (items[i].binary || {}).data;
  if (!b) continue;
  const name = String(b.fileName || '').split('/').pop();
  let buf; try { buf = await this.helpers.getBinaryDataBuffer(i, 'data'); } catch (e) { continue; }
  if (/^sponsor_/.test(name)) files[name] = buf.toString('utf8'); else dl = { name, text: buf.toString('utf8') };
}
const json = name => { try { return JSON.parse(files[name] || 'null'); } catch (e) { return null; } };
const info = (() => { try { return $('Sponsor Register Info').first().json || {}; } catch (e) { return {}; } })();
// the register: today's download when it looks complete, else the saved copy
let reg = { orgs: new Map(), index: new Map(), rows: 0 }, register = { source: 'none', date: '', rows: 0 };
if (dl) {
  const r = sponsorIndex(dl.text);
  if (r.rows >= (SC.min_rows || 50000)) { reg = r; register = { source: 'downloaded', date: (dl.name.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || String(info.public_updated_at || '').slice(0, 10), rows: r.rows }; }
}
const dlNote = dl ? (register.source === 'downloaded' ? '' : 'the download looked incomplete') : `the download failed${info.error ? ' (' + clean(info.error.message || info.error).slice(0, 80) + ')' : ''}`;
if (register.source === 'none' && files['sponsor_register.csv']) {
  const r = sponsorIndex(files['sponsor_register.csv']);
  const m = json('sponsor_register.json') || {};
  if (r.rows) { reg = r; register = { source: 'saved copy', date: m.date || '', rows: r.rows }; }
}
const dayMs = d => /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) : NaN;
register.age_days = Number.isFinite(dayMs(register.date)) ? Math.round((dayMs(CFG.today) - dayMs(register.date)) / 86400000) : null;
register.stale = register.source === 'none' || register.age_days == null || register.age_days > (SC.max_age_days || 7);
register.note = dlNote;
// your shortlist: Tier A names count as confirmed; Step 4 is its Companies House result for each register name
const sl = SC.use_shortlist ? (json('sponsor_shortlist.json') || {}) : {};
const tierA = new Set((sl.tier_a || []).map(x => lc(clean(x))));
const step4 = new Map(Object.entries(sl.step4 || {}).map(([k, v]) => [lc(clean(k)), v]));
const cache = json('sponsor_ch_cache.json') || {};
cache.status = cache.status || {}; cache.brand = cache.brand || {}; cache.sw = cache.sw || {};
const fresh = c => c && c.checked && (dayMs(CFG.today) - dayMs(String(c.checked).slice(0, 10))) / 86400000 <= (CH.recheck_days || 30);
const inMarket = m => (SC.markets || ['UK']).includes(normMarket(m));
// every company to check
const companies = new Map();
const add = (name, market, from) => {
  const n = normName(name); if (!n) return;
  const c = companies.get(n) || { company: clean(name), uk: false, from: [] };
  if (inMarket(market)) c.uk = true;
  if (!c.from.includes(from)) c.from.push(from);
  companies.set(n, c);
};
for (const r of readRows('Read Target Companies')) add(cellOf(r, 'Company'), cellOf(r, 'Market'), 'Target Companies');
for (const r of readRows('Read Pipeline')) if (inMarket(cellOf(r, 'Market'))) add(cellOf(r, 'Company'), cellOf(r, 'Market'), 'Pipeline');
for (const r of readRows('Read Outreach')) if (inMarket(cellOf(r, 'Market'))) add(cellOf(r, 'Company'), cellOf(r, 'Market'), 'Outreach');
let disc = {}; try { disc = $('Discovered Postings').first().json || {}; } catch (e) {}
for (const d of disc.discovered || []) if (inMarket(d.market)) add(d.company, d.market, 'discovery');
let srcs = {}; try { srcs = $('Sources Done').first().json || {}; } catch (e) {}   // Batch C: roles from the job sources
for (const d of srcs.discovered || []) if (inMarket(d.market)) add(d.company, d.market, 'discovery');
// what each one is on the register
const by_company = {};
const ch_requests = [];
const statusOf = (org, legalWhy) => {
  const s4 = step4.get(lc(org.name));
  if (s4 && s4[0] === 'Pass') return { status: 'Yes', why: `${legalWhy}; Companies House active (your shortlist)` };
  if (s4 && s4[0] === 'Fail') return { status: 'No', why: `${legalWhy}; Companies House: ${s4[1] || 'not active'} (your shortlist)` };
  const cs = cache.status[lc(org.name)];
  // C3: a "not found" entry is looked up again after not_found_days (7), or at once when the name searched then is not the
  // name Companies House would be searched by now (a ch_names entry added since)
  const chNow = (Object.entries(SC.ch_names || {}).find(([r]) => lc(r) === lc(org.name)) || [])[1] || org.name;
  const missStale = cs && !cs.number && (lc(cs.q || org.name) !== lc(chNow) || (dayMs(CFG.today) - dayMs(String(cs.checked).slice(0, 10))) / 864e5 > (CH.not_found_days || 7));
  if (cs && fresh(cs) && !(missStale && CH.enabled)) {
    // Batch D: the register lists it and nothing on Companies House says it has closed: Yes, with the note
    if (!cs.number) return { status: 'Yes', why: `${legalWhy}; not found on Companies House by that name (the register lists it)` };
    const v = chVerdict(cs.status, cs.detail, cs.number);
    // score-v23: a closed-after-conversion record is looked up again (the search now prefers the active record)
    if (v.status === 'Check' && CH.enabled && !cs.pick2) return { status: 'Check', why: `${legalWhy}; Companies House status not checked yet`, ch: 'status' };
    return { status: v.status, why: `${legalWhy}; ${v.note}` };
  }
  if (s4 && s4[0] === 'Check') return { status: 'Check', why: `${legalWhy}; your shortlist marks its Companies House check as Check`, ...(CH.enabled ? { ch: 'status' } : {}) };
  if (CH.enabled) return { status: 'Check', why: `${legalWhy}; Companies House status not checked yet`, ch: 'status' };
  return { status: 'Check', why: `${legalWhy}; company status not checked (Companies House key not set up)` };
};
// pm3: each company's website (Target Companies' Website Domain, or a domain a discovered role carries)
const LL = SC.legal_lookup || {};
const domainOf = new Map();
for (const r of readRows('Read Target Companies')) { const d = lc(clean(cellOf(r, 'Website Domain'))).replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (d && /\./.test(d)) domainOf.set(normName(cellOf(r, 'Company')), d); }
for (const d of [...(disc.discovered || []), ...(srcs.discovered || [])]) if (d.domain && !domainOf.has(normName(d.company))) domainOf.set(normName(d.company), lc(d.domain));
cache.legal = cache.legal || {};
const legalStats = { read: 0, found: 0, matched: 0, blocked: 0, none: 0 };
const getPage = careersGet(o => this.helpers.httpRequest(o));
const legalFresh = c => c && c.checked && (dayMs(CFG.today) - dayMs(String(c.checked).slice(0, 10))) / 864e5 <= (LL.recheck_days || 180);
const swNow = {}, regLines = {};   // score-v23: the register line of each name found, quoted in a sponsor change
for (const [n, c] of companies) {
  let f = sponsorFind(c.company, reg, SC.confirmed || {}, tierA);
  // a name Companies House found for this brand earlier (cached)
  const cb = cache.brand[n];
  if (!f.org && f.match !== 'confirmed' && cb && cb.legal && fresh(cb) && reg.orgs.get(lc(cb.legal))) f = { match: 'companies house', org: reg.orgs.get(lc(cb.legal)), why: 'name found on Companies House' };
  // pm3: not on the register by its brand: the legal name from its own home page, read once
  if (!f.org && f.match !== 'confirmed' && c.uk && LL.enabled && register.source !== 'none') {
    let cl = cache.legal[n];
    const dom = domainOf.get(n);
    if (!legalFresh(cl) && dom && legalStats.read < (LL.max_per_run || 10)) {
      legalStats.read++;
      const url = `https://${/^www\./.test(dom) || dom.split('.').length > 2 ? dom : 'www.' + dom}/`;
      try { const html = await getPage(url, { text: true }); const got = legalNamesFrom(html); cl = { company: c.company, checked: CFG.today, url, names: got.names.slice(0, 5), number: got.number }; }
      catch (e) { const m = String(e.message || e); cl = { company: c.company, checked: CFG.today, url, names: [], number: '', ...(m.startsWith(CS_BLOCKED) ? { blocked: m.slice(CS_BLOCKED.length).slice(0, 80) } : { error: m.slice(0, 80) }) }; }
      cache.legal[n] = cl;
      if (cl.blocked) legalStats.blocked++; else if (cl.names.length) legalStats.found++; else legalStats.none++;
    }
    if (cl && (cl.names || []).length) {
      const lo = legalOrg(reg, cl.names);
      cl.register = lo ? lo.org.name : '';
      if (lo) { f = { match: 'website', org: lo.org, why: `legal name "${lo.name}" from ${hostOfUrl(cl.url)}` }; legalStats.matched++; }
    }
  }
  const res = { company: c.company, uk: c.uk, from: c.from, match: f.match, legal: f.org ? f.org.name : '', candidates: f.candidates || [] };
  if (register.source === 'none') Object.assign(res, { status: 'Check', why: 'the sponsor register could not be read (no download and no saved copy)' });
  else if (f.org) {
    const lic = sponsorLicence(f.org);
    swNow[lc(f.org.name)] = f.org.sw || 'other';
    regLines[lc(f.org.name)] = `${f.org.name} (${f.org.towns.join(', ') || 'no town'}): ${f.org.sw === 'A' ? 'Skilled Worker, A rating' : f.org.sw === 'B' ? 'Skilled Worker, B rating' : f.org.routes.join('; ')}`;
    if (!lic.ok) Object.assign(res, { status: 'No', why: lic.why });
    else Object.assign(res, statusOf(f.org, `${f.org.name} (${f.why}): Skilled Worker, A-rated`));
    // score-v23: a new company (found by discovery or the job sources) matched only by its brand on the register is checked on
    // Companies House first: its legal name (and town) must be that register name
    if (f.match === 'exact' && !c.from.includes('Target Companies') && CH.enabled && !(cb && cb.v2 && fresh(cb)) && res.status !== 'No')
      Object.assign(res, { status: 'Check', why: `${f.org.name} (same name as the brand; Companies House not checked yet)`, ch: 'brand', candidates: [f.org.name] });
  } else if (f.match === 'confirmed') Object.assign(res, { status: 'No', why: f.why });
  else if (f.match === 'none') Object.assign(res, { status: 'No', why: 'not on the register' }, CH.enabled && !(cb && cb.v2 && fresh(cb)) ? { ch: 'brand' } : {});
  else Object.assign(res, { status: 'Check', why: `${f.why}; possible register names: ${res.candidates.slice(0, 3).join(' | ')}` }, CH.enabled && !(cb && cb.v2 && fresh(cb)) ? { ch: 'brand' } : {});
  // brand searches only for UK companies; a status check for any company found on the register (a non-UK target can post a UK role)
  if (res.ch && (c.uk || res.ch === 'status')) {
    // a brand lookup can only land on a licensed register name that contains the brand as a word: those names go with it
    // score-v23: every register name that starts with the brand or contains it as a word (any rating: a B-rated legal name is
    // a No, not a miss), A-rated first, with its towns, so CH Pick matches by full legal name and town
    const cands = [];
    if (res.ch === 'brand') {
      const k = sponsorKey(c.company);
      const all = [];
      for (const [key, list] of reg.index) {
        if (key.startsWith('c:') || !(key === k || key.startsWith(k + ' ') || (' ' + key + ' ').includes(' ' + k + ' '))) continue;
        for (const o of list) if (!all.includes(o)) all.push(o);
        if (all.length >= 400) break;
      }
      all.sort((a, b) => (b.sw === 'A') - (a.sw === 'A'));
      for (const o of all.slice(0, 120)) cands.push({ name: o.name, key: sponsorKey(o.name), full: sponsorFullKey(o.name), towns: o.towns, sw: o.sw || '' });
    }
    // score-v16: a register name filed under another name on Companies House is searched by that name (ch_names)
    const chName = res.ch === 'status' ? (Object.entries(SC.ch_names || {}).find(([r]) => lc(r) === lc(res.legal)) || [])[1] || res.legal : c.company;
    ch_requests.push({ uk: c.uk, kind: res.ch, key: n, q: chName, brand_key: sponsorKey(c.company), reg_name: res.ch === 'status' ? res.legal : '', company: c.company, cands });
  }
  by_company[n] = res;
}
// Companies House lookups: UK companies first (sort is stable), at most max_lookups a run (the rest wait for the next run)
ch_requests.sort((a, b) => (b.uk - a.uk));
const lookups = CH.enabled ? ch_requests.slice(0, CH.max_lookups || 60) : [];
return [{ json: { register, by_company, ch_requests: lookups, ch_waiting: Math.max(0, ch_requests.length - lookups.length), cache, legal_lookup: legalStats, sw_now: swNow, reg_lines: regLines, shortlist_source: sl.source || '' } }];
