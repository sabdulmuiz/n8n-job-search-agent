// UK SPONSOR CHECK, finish (sponsor-v1): the Companies House results (when the API ran) on top of the register match,
// then what changed since the last run, the Holds lines, and the files to save (the summary and the Companies House cache).
//  - licence lost: a company whose Target Companies row says Yes is now No, or a register name that was A-rated is
//    now B-rated or gone. Each gets a Holds row (stage "sponsor"); Build Run Output writes the change to Target Companies.
//  - the "(sponsor check)" Holds line: register date and source, the counts, the companies to confirm, and a warning when
//    the copy in use is older than max_age_days.
//@helpers
const SC = CFG.sponsor_check || {};
const m = JSON.parse(JSON.stringify($('Sponsor Match').first().json));
const { register, by_company } = m;
const cache = m.cache || { status: {}, brand: {}, sw: {} };
let picks = [], profiles = [];
try { picks = $('CH Pick').all().map(i => i.json || {}); profiles = $('CH Profile').all().map(i => i.json || {}); } catch (e) { picks = []; }
let looked = 0, failed = 0;
picks.forEach((p, i) => {
  const res = by_company[p.key];
  if (!res || !p.kind) return;
  if (p.failed) { failed++; res.why += ' (Companies House lookup failed: ' + p.failed + ')'; return; }
  looked++;
  const pr = p.number ? (profiles[i] || {}) : {};
  const status = clean(pr.company_status || p.search_status), detail = clean(pr.company_status_detail || '');
  const entry = { number: p.number, title: p.title, status, detail, checked: CFG.today, pick2: true, q: p.q };   // C3: the name searched
  if (p.kind === 'status') {
    cache.status[lc(p.reg_name || p.q)] = entry;   // kept under the register name (ch_names may search another)
    if (!p.number) Object.assign(res, { status: res.status === 'No' ? 'No' : 'Yes', why: res.why.replace(/; Companies House status not checked yet$/, '') + '; not found on Companies House by that name (the register lists it)' });   // Batch D
    else { const v = chVerdict(status, detail, p.number); Object.assign(res, { status: v.status, why: res.why.replace(/; Companies House status not checked yet$/, '') + '; ' + v.note }); }
  } else {
    cache.brand[p.key] = { legal: p.legal || '', checked: CFG.today, v2: true };   // score-v23: v2 = looked up the Companies House-first way
    // Batch D: a brand that is a register name as it stands (same name, or the register's own "t/a <brand>"), A-rated, is Yes when
    // Companies House shows no other live company with exactly that name: the namesake check found nothing against it
    const reg0 = (res.candidates || [])[0] || res.legal || '';
    if (!p.legal && res.match === 'exact' && res.status === 'Check' && reg0 && (!p.ch_same || /\s(?:t\/a|trading as)\s/i.test(reg0))) {
      Object.assign(res, { status: 'Yes', legal: reg0, candidates: [], why: `${reg0} (same name as the brand; Companies House shows no other company by that name): Skilled Worker, A-rated` });
      return;
    }
    if (!p.legal) {
      // score-v23: nothing on Companies House matched a register name: say what Companies House shows, and the top 3 register
      // names to check (Notes), instead of a bare "not on the register"
      const chSaid = (p.ch_names || []).length ? `Companies House: ${p.ch_names.join(' | ')}, none of them on the register` : 'Companies House: no live company by that name';
      const top3 = (res.candidates || []).slice(0, 3);
      if (res.status === 'Check' && /Companies House not checked yet/.test(res.why)) res.why = res.why.replace('; Companies House not checked yet', '');
      res.why = `${res.why}; ${chSaid}${top3.length && res.status === 'Check' && !/possible register names/.test(res.why) ? '; possible register names: ' + top3.join(' | ') : ''}`;
      return;
    }
    cache.status[lc(p.legal)] = entry;
    res.legal = p.legal; res.match = 'companies house'; res.candidates = [];
    const where = `${p.legal} (Companies House ${p.title}, ${p.number}${p.town ? ', ' + p.town : ''}${p.town && !p.town_ok ? '; the register lists another town' : ''})`;
    if (p.sw && p.sw !== 'A') { Object.assign(res, { status: 'No', why: `${where}: on the register, but ${p.sw === 'B' ? 'B-rated (cannot sponsor new hires)' : 'not for the Skilled Worker route'}` }); return; }
    const v = chVerdict(status, detail, p.number);
    // Batch D: the town is only a tiebreak. A full legal-name match whose register name is the brand (or a same-brand UK
    // entity) stays Yes in another town; any other pair in another town is Check.
    const townOnly = v.status === 'Yes' && !p.town_ok && !(p.full && sponsorSameBrand(p.brand_key || sponsorKey(res.company), sponsorKey(String(p.legal).split(/\s+(?:t\/a|trading as)\s+/i)[0])));
    Object.assign(res, { status: townOnly ? 'Check' : v.status, why: `${where}: Skilled Worker, A-rated; ${v.note}` });
  }
});
// what changed: a Yes in Target Companies that is now No; an A-rated register name now B-rated or gone
const holds = [];
const prev = new Map();
for (const r of readRows('Read Target Companies')) prev.set(normName(cellOf(r, 'Company')), cellOf(r, 'Hires Expats / Sponsors?'));
const changes = [];
for (const [n, res] of Object.entries(by_company)) {
  if (register.source === 'none') break;
  const was = prev.get(n), swWas = res.legal ? (cache.sw || {})[lc(res.legal)] : '';
  const swNow = res.legal ? (m.sw_now || {})[lc(res.legal)] : '';
  let what = '';
  // score-v23: "licence lost" only when the register itself changed (A to B, or the A-rated name gone); a Companies House
  // change is reported as what it is, and the register line is quoted
  const regLine = res.legal && (m.reg_lines || {})[lc(res.legal)] ? ` Register line: ${(m.reg_lines || {})[lc(res.legal)]}.` : '';
  if (swWas === 'A' && swNow === 'B') what = `${res.legal} dropped to a B rating on the register of ${register.date}`;
  else if (lc(was) === 'yes' && res.status === 'No' && !/companies house/i.test(res.why)) what = `no longer a licensed sponsor on the register of ${register.date} (${res.why})`;
  if (what) {
    res.lost = what;
    changes.push({ company: res.company, what });
    holds.push(holdRow(res.company, '', 'sponsor', `UK sponsor licence lost: ${what}. Its UK roles are held from now on; check any you have applied to.`, ''));
  } else if (lc(was) === 'yes' && res.status !== 'Yes' && /companies house/i.test(res.why)) {
    changes.push({ company: res.company, what: `Companies House: ${res.why}` });
    holds.push(holdRow(res.company, '', 'sponsor', `UK sponsor: still licensed on the register of ${register.date}, but ${res.why}. Status now ${res.status}; its UK roles are held until you confirm.${regLine}`, ''));
  }
}
cache.sw = { ...(cache.sw || {}), ...(m.sw_now || {}) };
// the summary line
const uk = Object.values(by_company).filter(r => r.uk);
const count = s => uk.filter(r => r.status === s).length;
const toConfirm = uk.filter(r => r.status === 'Check').map(r => r.company);
const age = register.age_days == null ? 'age unknown' : `${register.age_days} day${register.age_days === 1 ? '' : 's'} old`;
const warn = register.stale ? ` WARNING: the register copy in use is ${register.source === 'none' ? 'missing' : age} (over ${SC.max_age_days || 7} days)${register.note ? ': ' + register.note : ''}.` : (register.note ? ` Note: ${register.note}; the saved copy was used.` : '');
const chLine = (SC.companies_house || {}).enabled ? ` Companies House: ${looked} looked up${failed ? ', ' + failed + ' failed' : ''}${m.ch_waiting ? ', ' + m.ch_waiting + ' wait for the next run' : ''}.` : ' Companies House: key not set up (company status from your shortlist only).';
const summary = `Register of ${register.date || 'unknown date'} (${register.source}, ${register.rows} rows). UK companies: ${count('Yes')} Yes, ${count('No')} No, ${count('Check')} Check.`
  + (toConfirm.length ? ` To confirm (register name): ${toConfirm.slice(0, 20).join(', ')}${toConfirm.length > 20 ? ' ...' : ''}.` : '') + chLine + warn;
holds.unshift(holdRow('(sponsor check)', '', 'sponsor', summary, ''));
const out = { register, by_company, holds, changes, counts: { yes: count('Yes'), no: count('No'), check: count('Check') }, to_confirm: toConfirm };
const dir = clean(SC.files_dir).replace(/\/+$/, '');
const file = (name, obj) => ({ data: Buffer.from(JSON.stringify(obj)).toString('base64'), mimeType: 'application/json', fileName: name });
return [
  { json: { ...out, path: dir ? dir + '/sponsor_check_last.json' : '' }, binary: { data: file('sponsor_check_last.json', { run_id: CFG.run_id, ...out }) } },
  { json: { path: dir ? dir + '/sponsor_ch_cache.json' : '' }, binary: { data: file('sponsor_ch_cache.json', cache) } }
];
