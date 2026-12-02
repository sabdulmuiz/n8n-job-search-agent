// RUN OUTPUT: the rows this run writes to your workbook.
//  - Pipeline: one row per role that passed fit + eligibility (Status Shortlisted), best first. IDs continue
//    from your highest Pipeline ID; formula columns get the same formulas as the table.
//  - Outreach: one row per drafted contact, linked to its Pipeline ID. Nothing is sent.
//  - Target Companies: researched rows updated (Status, Contact Found?, Last Researched, empty Careers Page /
//    Domain), and companies found by discovery added.
//  - Holds (every skip, with the reason) and one Runs row, in the style of Tim Scheuer's demo report.
//  - A Runs row an earlier run could not save (kept in Holds, stage "runs") is added again with this run's.
//@helpers
// score-v29: the first link that shows a known system (a job board or a careers site with a reader); a LinkedIn or plain page gives none
const linkPlatform = links => { for (const u of links) { if (!u || isLinkedInJob(u)) continue; const d = careersPlatform(u, ''); if (d && d.board && d.platform !== 'cornerstone') return d; } return null; };
const safe = (name, fn) => { try { return fn($(name)); } catch (e) { return null; } };
// score-v22: Role Details Done passes Intake's companies on, with its "(role-first)" descriptions line
const intake = safe('Role Details Done', n => n.first().json._intake) || safe('Intake', n => n.first().json._intake) || { stats: {}, holds: [], targets_new: [] };
const companies = safe('Collect Company Results', n => n.first().json.results) || [];
let rowResults = [];
try { rowResults = $input.all().map(i => (i.json || {}).row_result).filter(r => r && !r.sentinel); } catch (e) {}
const hunterFb = safe('Use Hunter Contacts', n => n.first().json) || { extra: [], resolved: [] };
const hunterPeople = safe('Hunter People', n => n.all().map(i => i.json)) || [];
const domainSearches = safe('Hunter Domain Search', n => n.all().length) || 0;
const S = CFG.pipeline_values, T = CFG.targets;
const F = {   // the tables' formula columns, written the way you would type them
  pipe_follow: '=IF([@[Applied Date]]<>"",[@[Applied Date]]+10,IF([@[Outreach Date]]<>"",[@[Outreach Date]]+10,""))',
  pipe_days: '=IF([@[Applied Date]]="","",TODAY()-[@[Applied Date]])',
  // finished rows get none: a reply, any Outcome, "Not sending" in Notes, or a closed Pipeline row (11 Nov 2026)
  // Batch C: the LinkedIn Job Link column shows LinkedIn URL (an agent column, a plain link) as a clickable "LinkedIn". The same
  // formula in every row, so Excel's own fill of a new row is right; it never holds a link of its own (the 7 Nov problem).
  pipe_li: '=IF([@[LinkedIn URL]]="","",HYPERLINK([@[LinkedIn URL]],"LinkedIn"))',
  out_follow: '=IF(OR([@[Date Sent]]="",[@[Replied?]]="Yes",[@Outcome]<>"",ISNUMBER(SEARCH("Not sending",[@Notes])),ISNUMBER(MATCH(IFERROR(INDEX(PipelineTbl[Status],MATCH([@[Linked Pipeline ID]],PipelineTbl[ID],0)),""),{"Rejected","Ghosted","Withdrawn","Expired","Not accepting applications"},0))),"",[@[Date Sent]]+7)'
};
const today = xlDate(CFG.today);
const marketCell = m => S.markets.includes(m) ? m : (m ? 'Other' : '');
const ATS = /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|myworkdayjobs\.com|smartrecruiters\.com|pinpointhq\.com|bamboohr\.com|teamtailor\.com|recruitee\.com|breezy\.hr|jobvite\.com|icims\.com|personio\.|zohorecruit|freshteam)/i;
const sourceOf = r => {
  const link = lc(r.job_link), host = hostOf(r.job_link);
  for (const [k, v] of S.sources) if (link.includes(lc(k))) return v;
  if (ATS.test(host) || (r.domain && (host === r.domain || host.endsWith('.' + r.domain)))) return 'Company site';
  if (/indeed\.|glassdoor\.|monster\.|jooble\./.test(host)) return 'Other';
  return /your job link \((page|ashby|lever|greenhouse|workable|smartrecruiters|pinpoint)/i.test(r.found_via || '') ? 'Company site' : 'Other';
};
// Batch C (score-v21): which source found the role (Found By)
const foundByOf = r => r.found_by || (r.pinned ? 'Your Job Link' : /^discovery \(/i.test(r.found_via || '') ? 'Google discovery' : 'Company board');
// priority order (score-v16): byRolePriority in the helpers: tier, track priority, newest by day, favoured sector, English-only, your Job Links, market, freshness, fit
const ageDay = ageDayOf;
const rank = byRolePriority;

// ---------- Pipeline ----------
const pipeRead = readRows('Read Pipeline');
let nextId = Math.max(0, ...pipeRead.map(r => Number(cellOf(r, 'ID'))).filter(Number.isFinite)) + 1;
const drafted = new Map(rowResults.filter(r => r.outreach_row).map(r => [r.job_link, r]));
const notDrafted = new Map(rowResults.filter(r => !r.outreach_row && r.job_link).map(r => [r.job_link, r]));
const fromHunter = new Map((hunterFb.extra || []).map(x => [x.job_link, x]));
const draftByPerson = new Map([...drafted.values()].map(r => [handleOf(r.contact.linkedin_url), r.job_link]));
// score-v11: one last check before any Pipeline row, on every route: the posting date must be within freshness_days of
// Date Added (today). Your own Job Links are the only exception. A role that fails goes to Holds instead.
const todayMs = Date.UTC(Number(CFG.today.slice(0, 4)), Number(CFG.today.slice(5, 7)) - 1, Number(CFG.today.slice(8, 10)));
const finalHolds = [];
// score-v16: SALES roles over the run's SALES cap wait in Holds (once per link) and come back on a later run
const capHeld = salesCapHeld(companies);
const capHeldBefore = new Set(readRows('Read Holds').filter(h => lc(cellOf(h, 'Stage')) === 'sales cap').map(h => canonUrl(cellOf(h, 'Job Link'))));
const roles = companies.flatMap(c => c.roles || []).filter(r => {
  const why = finalCheckWhy(r);
  if (why) finalHolds.push(holdRow(r.company, r.role, 'final check', `${why} Not added to Pipeline. ${r.job_link}`, r.domain || '', r.job_link));
  if (why) return false;
  if (capHeld.has(r.job_link)) {
    if (!capHeldBefore.has(canonUrl(r.job_link))) finalHolds.push(holdRow(r.company, r.role, 'sales cap', `SALES cap: wait for next run (at most one in ${(CFG.sales_cap || {}).one_in} of a run's new Pipeline rows is SALES). Tier ${r.tier}, fit ${r.fit_score}. ${r.job_link}`, r.domain || '', r.job_link));
    return false;
  }
  return true;
}).sort(rank);
const idByLink = new Map();
const pipeline_rows = [];
for (const r of roles) {
  const id = nextId++;
  idByLink.set(r.job_link, id);
  const d = drafted.get(r.job_link), nd = notDrafted.get(r.job_link), hx = fromHunter.get(r.job_link);
  const ct = (d && d.contact) || (nd && nd.contact) || (hx && { name: hx.contact_name, role: hx.contact_role, linkedin_url: hx.linkedin_url, email: hx.email, email_status: hx.email_status })
    || (r.contact_name ? { name: r.contact_name, role: r.contact_role, linkedin_url: r.linkedin_url, email: '', email_status: '' } : null);
  const notes = [r.location_note, r.repost_note, r.snippet_note, r.seniority_note, r.lang_note, r.track_note, r.flag_note, r.pay_note].filter(Boolean);
  if (!ct && r.contact_why) notes.push(r.contact_why + ((hunterFb.refused || {})[r.job_link] ? ' ' + hunterFb.refused[r.job_link].join('; ') + '.' : ''));
  if (hx && !d) notes.push('Contact found by the Hunter fallback.');
  if (ct && !d) {
    const other = draftByPerson.get(handleOf(ct.linkedin_url));
    if (other && other !== r.job_link) notes.push('Same contact as another role this run (one note covers both).');
    else if (nd && nd.no_draft) notes.push('No draft: ' + nd.no_draft + '.');
  }
  const cv = r.tier === 'A' ? S.cv_version.A : (S.cv_version.B === 'track' ? cvMaster(r.track, r.role) : S.cv_version.B);   // the track's own master; product analyst -> BA
  const next = r.tier === 'A' ? (d ? S.next_action.A : S.next_action.A_no_draft) : String(S.next_action.B || '').replace('{cv}', cv);
  pipeline_rows.push({
    'ID': id, 'Date Added': today, 'Company': coName(r.company), 'Role': r.role, 'Track': r.track, 'Market': marketCell(r.market),
    'Tier': r.tier, 'Source': sourceOf(r), 'Job Link': r.job_link, 'Posted Date': xlDate(r.posted_date),
    'Visa Sponsored?': r.visa || 'Unknown', 'Salary (as listed)': r.salary || '', 'CV Version': cv, 'Applied Date': '', 'Status': S.status,
    'Contact Name': ct ? ct.name : '', 'Contact Role': ct ? ct.role : '',
    'Contact Email / LinkedIn': ct ? [ct.email_status === 'valid' ? ct.email : '', ct.linkedin_url].filter(Boolean).join(' | ') : '',
    'Outreach Date': '', 'Interview Date': '', 'Follow-up Due': F.pipe_follow, 'Days Since Applied': F.pipe_days,
    'Next Action': next, 'Notes': notes.concat((r.tools || []).length ? [`Tools named: ${r.tools.join(', ')}.`] : []).join(' '),   // score-v18: tool tags last
    'Fit Score': r.fit_score, 'Fit Reason': r.fit_reason, 'Missing Info': r.missing_info || 'none', 'Apply Link': r.apply_url || r.job_link,
    'Job ID': r.job_id, 'Date Source': r.date_source, 'Found Via': r.found_via, 'Run ID': CFG.run_id,
    'Agent Version': `${CFG.prompt_version}; score: ${r.score_model}${d && d.draft_model ? '; draft: ' + d.draft_model : ''}`,
    'LinkedIn Job Link': F.pipe_li, 'Found By': foundByOf(r), 'LinkedIn URL': r.li_link || (/linkedin\.com\/jobs\/view/i.test(r.job_link || '') ? r.job_link : '')
  });
}

// ---------- Outreach (with a check for notes that read the same) ----------
const bigrams = (s, drop) => {
  let t = ' ' + lc(s) + ' ';
  for (const x of drop) if (clean(x).length > 2) t = t.split(lc(clean(x))).join(' ');
  const w = t.replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const out = new Set();
  for (let i = 0; i < w.length - 1; i++) out.add(w[i] + ' ' + w[i + 1]);
  return out;
};
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
const earlier = readRows('Read Outreach').filter(r => cellOf(r, 'LinkedIn Note (draft)')).slice(-30)
  .map(r => ({ who: cellOf(r, 'Name'), set: bigrams(cellOf(r, 'LinkedIn Note (draft)'), [cellOf(r, 'Name'), cellOf(r, 'Name').split(' ')[0], cellOf(r, 'Company')]) }));
const outreach_rows = [];
for (const res of [...drafted.values()].filter(x => idByLink.has(x.job_link)).sort((a, b) => (idByLink.get(a.job_link) || 0) - (idByLink.get(b.job_link) || 0))) {
  const row = { ...res.outreach_row, 'Market': marketCell(res.outreach_row.Market), 'Follow-up Due': F.out_follow, 'Linked Pipeline ID': idByLink.get(res.job_link) || '' };
  const role = (roles.find(x => x.job_link === res.job_link) || {}).role || '';
  const mine = bigrams(row['LinkedIn Note (draft)'], [row.Name, String(row.Name).split(' ')[0], row.Company, role]);
  const close = earlier.map(e => ({ ...e, sim: jaccard(mine, e.set) })).sort((a, b) => b.sim - a.sim)[0];
  if (close && close.sim >= 0.85) row.Notes = `${row.Notes} Reads almost the same as the note to ${close.who}: add a line about them before sending.`;
  earlier.push({ who: row.Name, set: mine });
  outreach_rows.push(row);
}

// ---------- Alumni searches (C3) ----------
// A company with a Tier A row this run gets one Google search for people from your university there, at most
// alumni.max_per_run a run and once per company every alumni.every_days (an Alumni row in Outreach, or an "alumni" Holds
// row, inside that time). The searches run after this node (Alumni Searches, Serper Alumni, Alumni Rows).
const AL = CFG.alumni || {};
const alumni_searches = [];
if (AL.enabled && (AL.schools || []).length) {   // the role's market decides which schools (alumniSchools)
  const dayNow = Math.floor(todayMs / 86400000), within = ms => Number.isFinite(ms) && dayNow - Math.floor(ms / 86400000) < (AL.every_days || 30);
  const runMs = id => { const m = String(id || '').match(/^(\d{4})(\d{2})(\d{2})T/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const recent = new Set([
    ...readRows('Read Outreach').filter(r => lc(cellOf(r, 'Type')) === 'alumni' && within(runMs(cellOf(r, 'Run ID')))).map(r => normName(cellOf(r, 'Company'))),
    ...readRows('Read Holds').filter(r => lc(cellOf(r, 'Stage')) === 'alumni' && within(toMs(cellOf(r, 'Date')))).map(r => normName(cellOf(r, 'Company')))]);
  const q = s => '"' + String(s).replace(/"/g, '') + '"';
  for (const r of pipeline_rows.filter(x => x.Tier === 'A')) {
    const k = normName(r.Company);
    const names = [...new Set(alumniSchools(r.Market).flatMap(s => s.match))];
    if (!names.length || recent.has(k) || alumni_searches.length >= (AL.max_per_run || 2)) continue;
    recent.add(k);
    const mk = CFG.markets[r.Market] || {};
    alumni_searches.push({ company: r.Company, market: r.Market, pipeline_id: r.ID, role: r.Role, track: r.Track,
      q: `site:linkedin.com/in (${names.map(q).join(' OR ')}) ${q(r.Company)}`, gl: mk.gl || 'us', num: 10 });
  }
}

// ---------- Target Companies ----------
const SPF = safe('Sponsor Finish', n => n.first().json) || null;   // sponsor-v1: the UK sponsor check
const SPC = CFG.sponsor_check || {};
const spMarkets = SPC.enabled ? (SPC.markets || ['UK']) : [];
const spOnOut = !!SPC.enabled && !!SPF && !!SPF.register && SPF.register.source !== 'none';
const tcByName = new Map();
for (const r of readRows('Read Target Companies')) { const k = r.Company !== undefined ? r.Company : cellOf(r, 'Company'); if (!tcByName.has(k)) tcByName.set(k, r); }
const isFirst = s => T.first.some(x => lc(x) === lc(s));
const contactFor = c => (c.roles || []).some(r => r.contact_name || fromHunter.has(r.job_link));
const visaYes = c => (c.roles || []).some(r => r.visa === 'Yes');
const targets_update = [];
// 20 Nov 2026: a row moved from the browser reader to a job system's reader keeps "[browser fallback: <list address>]" in Notes;
// when that reader is blocked (a 429, say) the row goes back to the browser reader instead of Google only
const csGoogleOnly = (upd, b) => {
  const fb = (String(upd.Notes || '').match(/\[browser fallback: ([^\]\s]+)\]/) || [])[1];
  if (fb && lc(b.platform) !== 'browser') {
    // 21 Nov 2026: the job system stays first (Muiz: keep Workday first); the browser list was used for today. One Notes line,
    // replaced each day, says so; the row is read by the job system again tomorrow.
    upd.Notes = clean(String(upd.Notes || '').replace(/ ?\S+ \S+ blocked \d{4}-\d{2}-\d{2}: (?:browser fallback used today|back on the browser reader)\./g, ''))
      + ` ${platformLabel(b.platform)} ${b.board} blocked ${CFG.today}: browser fallback used today.`;
    return true;
  }
  upd['Careers Platform'] = 'Google only'; upd['Careers Board'] = `blocked ${CFG.today}: ${platformLabel(b.platform)} ${b.board}`; return true; };
const autofill_holds = [];
const today_text = CFG.today;
for (const c of companies.filter(c => c.source === 'targets' && c.tc_name !== '')) {
  const raw = tcByName.get(c.tc_name);
  if (!raw) continue;
  const upd = { ...raw };
  const set = (k, v) => { if (v !== '' && v != null && upd[k] !== v) { upd[k] = v; return true; } return false; };
  let changed = false;
  // a company whose scoring failed (both models, after the retries) stays as it was, so the next run tries again (score-v10)
  if (!c.pinned_only && !c.scoring_failed) {
    if (isFirst(cellOf(raw, 'Status'))) changed = set('Status', T.after_research) || changed;
    changed = set('Last Researched', today) || changed;
  }
  if (contactFor(c)) changed = set('Contact Found?', 'Yes') || changed;
  // score-v11: an empty or "Unknown" Sector is filled from what the company's board or postings say it does
  if (!cellOf(raw, 'Sector') || /^unknown\b/i.test(cellOf(raw, 'Sector'))) {
    const sec = sectorOf([c.board_about, c.about_text].join(' '));
    if (!/^unknown\b/i.test(sec)) changed = set('Sector', sec) || changed;
  }
  // an empty Careers Page / Domain: a job board the agent read (one you linked, one auto-fill found, or a guessed
  // one whose jobs name the company) comes before the company's own careers page
  const af = c.autofill && c.autofill.tried ? c.autofill : null;
  const filled = [], missed = [];
  const careers = (c.board_pages || [])[0] || c.guessed_board_ok || (af ? af.careers : '');
  if (!cellOf(raw, 'Careers Page')) { if (careers && set('Careers Page', careers)) filled.push('Careers Page'); else if (af) missed.push('Careers Page (' + (c.autofill_board_why || af.why.find(w => /job board|search/.test(w)) || 'no job board or careers page found for it') + ')'); }
  if (!cellOf(raw, 'Website Domain')) { if (c.domain && set('Website Domain', c.domain)) filled.push('Website Domain'); else if (af) missed.push('Website Domain (' + (af.why.find(w => /site named|search/.test(w)) || 'not found') + ')'); }
  if (filled.length) { changed = true; set('Notes', [cellOf(raw, 'Notes'), `${filled.join(' and ')} filled by agent: check (${today_text}).`].filter(Boolean).join(' ')); }
  if (af && missed.length) autofill_holds.push(holdRow(c.company, '', 'auto-fill', `Not filled: ${missed.join('; ')}. Fill it in yourself; the agent does not search for it again.`, c.domain || ''));
  // Company LinkedIn Name: the name a LinkedIn job page for this company shows, only when the cell is empty
  if (c.li_company && !cellOf(raw, 'Company LinkedIn Name')) changed = set('Company LinkedIn Name', c.li_company) || changed;
  if (!spMarkets.includes(c.market) && ['', 'verify'].includes(lc(cellOf(raw, 'Hires Expats / Sponsors?'))) && visaYes(c)) changed = set('Hires Expats / Sponsors?', 'Yes') || changed;
  // score-v20: Careers Platform / Careers Board. A careers site that blocked the agent becomes "Google only" (with the reason in
  // Careers Board); an empty pair is filled when the Careers Page links to a system the agent knows.
  const blocked = (c.careers_status || []).find(x => x.status === 'blocked');
  if (blocked && !/^google only/i.test(cellOf(raw, 'Careers Platform'))) changed = csGoogleOnly(upd, blocked) || changed;   // or back to the browser reader (20 Nov 2026)
  else if (!cellOf(raw, 'Careers Platform')) { const d = linkPlatform([upd['Careers Page'] || cellOf(raw, 'Careers Page'), cellOf(raw, 'Job Link')]); if (d) { changed = set('Careers Platform', platformLabel(d.platform)) || changed; set('Careers Board', d.board); } }
  if (changed) targets_update.push(upd);
}
// score-v20: careers sites the daily board check found blocked: their companies' rows become "Google only" too
for (const b of (safe('Board Check', n => n.first().json.careers_blocked) || [])) for (const name of b.companies || []) {
  const raw = [...tcByName.values()].find(r => normName(cellOf(r, 'Company')) === normName(name));
  if (!raw || /^google only/i.test(cellOf(raw, 'Careers Platform'))) continue;
  let upd = targets_update.find(u => u.Company === raw.Company);
  if (!upd) { upd = { ...raw }; targets_update.push(upd); }
  csGoogleOnly(upd, b);
}
// sponsor-v1: every UK row (sponsor_check.markets) gets the sponsor check's answer in "Hires Expats / Sponsors?" (Yes, No or
// Check) and one line in Notes, in square brackets, with the register's name for it; the line is replaced, never repeated.
// A row is written only when the answer or the line (apart from its date) changed.
const spNote = res => `[UK sponsor ${SPF.register.date}: ${res.status === 'Check' ? 'confirm the register name. ' : ''}${res.lost ? 'LICENCE LOST: ' : ''}${res.why}]`;
const spStrip = t => String(t || '').replace(/\s*\[UK sponsor [^\]]*\]/g, '').trim();
const spBody = t => (String(t || '').match(/\[UK sponsor [^:\]]*: ([^\]]*)\]/) || [])[1] || '';
if (spOnOut) for (const raw of tcByName.values()) {
  if (!spMarkets.includes(normMarket(cellOf(raw, 'Market')))) continue;
  const res = (SPF.by_company || {})[normName(cellOf(raw, 'Company'))];
  if (!res) continue;
  const line = spNote(res);
  const sameLine = spBody(cellOf(raw, 'Notes')) === spBody(line);
  if (lc(cellOf(raw, 'Hires Expats / Sponsors?')) === lc(res.status) && sameLine) continue;
  let upd = targets_update.find(u => u.Company === raw.Company);
  if (!upd) { upd = { ...raw }; targets_update.push(upd); }
  upd['Hires Expats / Sponsors?'] = res.status;
  upd.Notes = [spStrip(upd.Notes), line].filter(Boolean).join(' ');
}
// score-v42: every Netherlands row gets the IND register's answer (Yes or No; Check leaves the cell alone) in "Hires Expats /
// Sponsors?" and one [NL sponsor <date>: ...] line in Notes, only when the cell is empty, Verify or Check, or the agent wrote it.
let NLO = {};
try { NLO = $('NL Sponsor').first().json || {}; } catch (e) {}
const nlLine = res => `[NL sponsor ${(NLO.nl_register || {}).date || CFG.today}: ${res.status === 'Yes' ? 'on the IND register as ' + (res.name || '?') : 'not on the IND register of recognised sponsors'}${res.match ? ' (' + res.match + ')' : ''}]`;
const nlStrip = t => String(t || '').replace(/\s*\[NL sponsor [^\]]*\]/g, '').trim();
if (CFG.nl_sponsor && CFG.nl_sponsor.enabled && (NLO.nl_register || {}).rows) for (const raw of tcByName.values()) {
  if (normMarket(cellOf(raw, 'Market')) !== (CFG.nl_sponsor.market || 'Netherlands')) continue;
  const res = (NLO.nl_by_company || {})[normName(cellOf(raw, 'Company'))];
  if (!res || !['Yes', 'No'].includes(res.status)) continue;
  const cur = lc(cellOf(raw, 'Hires Expats / Sponsors?')), mine = /\[NL sponsor /.test(String(cellOf(raw, 'Notes') || ''));
  if (!['', 'verify', 'check'].includes(cur) && !mine) continue;
  const line = nlLine(res);
  if (cur === lc(res.status) && String(cellOf(raw, 'Notes') || '').includes(line.replace(/^\[NL sponsor [^:]*/, ''))) continue;
  let upd = targets_update.find(u => u.Company === raw.Company);
  if (!upd) { upd = { ...raw }; targets_update.push(upd); }
  upd['Hires Expats / Sponsors?'] = res.status;
  upd.Notes = [nlStrip(upd.Notes), line].filter(Boolean).join(' ');
}
const trackFit = t => (t || []).length === 1 ? t[0] : 'Multiple';
// score-v10: a new row from discovery gets the board's own company name, the market of its roles (never the search's),
// a Sector, the board's front page as Careers Page and one clean Job Link. A researched company with no
// a role that fits your tracks in one of your markets (in Pipeline, or held for a reason such as its age) is not added:
// one Holds row per discovered link says why (and keeps the link from being researched again).
const discMarket = (c, roles) => {
  const ms = [...(roles || []).map(r => r.market), ...(c.disc_seen || []).filter(x => x.track && !x.excluded).map(x => x.market), ...(c.discovered || []).map(d => d.market)]
    .filter(m => m && m !== 'Other');
  return ms.sort((a, b) => rankOfMarket(a) - rankOfMarket(b))[0] || '';
};
// sponsor-v1: a new UK row carries the sponsor check's answer (discovery adds only licensed sponsors)
const spRes = (c, roles) => spOnOut && spMarkets.includes(marketCell(discMarket(c, roles) || c.market)) ? (SPF.by_company || {})[normName(c.company)] || null : null;
const tcRow = (c, researched, roles) => {
  const link = cleanLink(((c.discovered || [])[0] || {}).link || '');
  const name = (c.board_name && c.source === 'discovery') ? c.board_name : c.company;
  return {
    'Company': coName(name), 'Market': marketCell(discMarket(c, roles) || c.market), 'Sector': sectorOf([c.board_about, c.about_text, ...(c.discovered || []).map(d => d.title + '. ' + (d.snippet || ''))].join(' ')),
    'Track Fit': trackFit(c.tracks),
    'Careers Page': (c.board_pages || [])[0] || boardFront(link), 'Hires Expats / Sponsors?': spRes(c, roles) ? spRes(c, roles).status : researched && visaYes(c) ? 'Yes' : 'Verify',
    'Contact Found?': researched ? (contactFor(c) ? 'Yes' : 'No') : '', 'Status': researched ? T.after_research : T.first[0],
    // score-v22: a company researched role-first came from the job sources (alert emails, Apify, JSearch, LinkedIn search)
    'Notes': (c.role_first ? `Added by the agent from job sources on ${CFG.today}: ` + (c.discovered || []).slice(0, 2).map(d => `${d.title} (${d.found_by || d.board || hostOf(d.link)})`).join('; ')
      : `Added by the agent from discovery on ${CFG.today}: ` + (c.discovered || []).slice(0, 2).map(d => `${d.title} (${d.board || hostOf(d.link)})`).join('; '))
      + (name !== c.company ? ` (search result named it "${c.company}")` : '')
      + (researched ? `. ${(roles || []).length} role(s) added to Pipeline.` : '.') + (spRes(c, roles) ? ' ' + spNote(spRes(c, roles)) : ''),
    'Website Domain': c.domain || '', 'Job Link': link, "Contact's LinkedIn": '', 'Startup': '',
    'Company LinkedIn Name': c.li_company || '', 'Last Researched': researched ? today : '',
    // score-v20: the system behind the Careers Page, when its link shows it
    // score-v29: or when one of its roles' own links does (a role-first or discovered role on BambooHR, Taleo, Zoho ...)
    ...(d => ({ 'Careers Platform': d ? platformLabel(d.platform) : '', 'Careers Board': d ? d.board : '' }))(linkPlatform([(c.board_pages || [])[0], boardFront(link), ...(c.discovered || []).flatMap(x => [x.link, x.apply_link, ...(x.links || [])])]))
  };
};
// a discovered company whose only result was a job page behind a bot check is not added (nothing was read)
const blockedOnly = c => !(c.roles || []).length && (c.holds || []).length > 0 && c.holds.every(h => h.stage === 'check yourself');
const discNotAdded = [];
const discResearched = companies.filter(c => c.source === 'discovery' && !blockedOnly(c));
// 20 Nov 2026: a recruitment agency (the same test that caps its roles at Tier B: its name, or one of its postings) is never a new target
const agencyCo = c => agencyWhy(c.board_name || c.company, '', '') || ((c.roles || []).find(r => r.agency) || {}).agency || '';
const discAdd = c => !c.scoring_failed && !!discMarket(c, c.roles) && !agencyCo(c);
for (const c of discResearched.filter(c => !discAdd(c))) {
  const why = c.scoring_failed ? 'scoring failed (retried when discovery finds it again)' : agencyCo(c) ? `recruitment agency (${agencyCo(c)})` : 'its roles are all outside your markets or tracks (Market Other, or off-track)';
  for (const d of c.discovered || []) discNotAdded.push(holdRow(c.board_name || c.company, d.title, 'intake', `Found by discovery and researched, not added to Target Companies: ${why}.`, c.domain || '', cleanLink(d.link)));
}
const targets_new = !T.add_discovered ? [] : [
  ...discResearched.filter(discAdd).map(c => tcRow(c, true, c.roles)),
  ...(intake.targets_new || []).map(c => tcRow(c, false, []))
];

// ---------- Holds and Runs ----------
const guard = safe('Control Done', n => n.first().json) || {};
const backupHolds = safe('Pick Domain Searches', n => n.first().json.holds) || [];   // backup search skipped (Hunter budget)
const controlHolds = guard.control_hold ? [holdRow('(control)', '', 'control', guard.control_hold, '')] : [];
// roles held while another role at the company is active name the kept role's Pipeline ID
const withIds = h => {
  if (!h._active_links) return h;
  const { _active_links, ...rest } = h;
  let i = 0;
  return { ...rest, reason: rest.reason.replace(/#NEW#/g, () => (l => idByLink.get(l) || (capHeld.has(l) ? 'none: the kept role waits for the SALES cap' : 'none: the kept role failed the final date check'))(_active_links[i++])) };
};
// C1: follow-up drafts. A sent Outreach row, after_days after Date Sent, not finished (Replied? Yes, any Outcome, Notes "Not
// sending", or its Pipeline row closed or expiring now), with no follow-up sent or drafted yet. Only its Follow-up (draft) cell is
// written (Follow-up Rows, Outreach Range, Write Follow-ups); the summary goes to Holds as "(follow-ups)".
const FU = CFG.follow_up || {};
const followups = [];
if (FU.enabled) {
  const expiringIds = new Set(((CFG.board_check || {}).mark_expired ? (safe('Board Check', n => n.first().json.expired) || []) : []).map(e => String(e.id)));
  const pipeById = new Map(pipeRead.map(r => [String(cellOf(r, 'ID')), r]));
  const closed = st => (CFG.closed_statuses || []).some(x => lc(x) === lc(clean(st)));
  for (const r of readRows('Read Outreach')) {
    const sent = Math.floor(toMs(cellOf(r, 'Date Sent')) / 86400000), now = Math.floor(Date.parse(CFG.today + 'T00:00:00Z') / 86400000);
    if (!Number.isFinite(sent) || now - sent < (FU.after_days || 7)) continue;
    if (cellOf(r, 'Follow-up Sent') || cellOf(r, 'Follow-up (draft)') || lc(cellOf(r, 'Type')) === 'follow-up') continue;
    const pid = String(cellOf(r, 'Linked Pipeline ID')), pr = pipeById.get(pid);
    if (lc(cellOf(r, 'Replied?')) === 'yes' || cellOf(r, 'Outcome') || /not sending|don[’']t send/i.test(cellOf(r, 'Notes')) || (pr && closed(cellOf(pr, 'Status'))) || expiringIds.has(pid)) continue;
    const first = clean(cellOf(r, 'Name')).split(' ')[0], role = pr ? cellOf(pr, 'Role') : '';
    const fill = proof => clean(String((role ? FU.template : FU.template_no_role || FU.template) || '').replace('[Name]', first).replace('[Role]', role || 'open').replace('[Proof]', proof).replace('[Ask]', FU.ask || ''));
    let text = fill(pr ? proofFor(cellOf(pr, 'Track')) : '');
    const max = CFG.limits.linkedin_note_max_chars - CFG.sender_first_name.length - 1;
    if (text.length > max) text = fill('');
    followups.push({ name: cellOf(r, 'Name'), company: cellOf(r, 'Company'), pipeline_id: pid, date_sent: cellOf(r, 'Date Sent'), text: text + '\n' + CFG.sender_first_name });
  }
}
const followHolds = followups.length ? [holdRow('(follow-ups)', '', 'follow-up', `Follow-up drafts written to Outreach (Follow-up (draft)) for: ${followups.map(f => `${f.name} (${f.company})`).join(', ')}. Review, then send them yourself.`, '')] : [];
const allHolds = [...controlHolds, ...followHolds, ...(intake.holds || []), ...discNotAdded, ...finalHolds, ...companies.flatMap(c => c.holds || []), ...rowResults.flatMap(r => r.holds || []), ...backupHolds, ...autofill_holds].map(withIds);
// score-v23 (Holds hygiene):
//  - a waiting role ("not scored") keeps one Holds row: a role already listed is updated in place (Date, Reason, Run ID;
//    Holds Range, Holds Updates, Update Holds), with the day it was first listed
//  - repeated filter reasons at one company are one row per run: Role "N roles", the titles and every link in Reason
//    (holdLinks reads them back), the first link in Job Link. "Another role ... is active" rows stay one per role.
const waitingRows = new Map();
for (const r of readRows('Read Holds')) if (lc(cellOf(r, 'Stage')) === 'not scored' && cellOf(r, 'Job Link')) {
  const k = canonUrl(cellOf(r, 'Job Link')), t = toMs(cellOf(r, 'Date'));
  const was = waitingRows.get(k); const first = (String(cellOf(r, 'Reason')).match(/waiting since (\d{4}-\d{2}-\d{2})/) || [])[1] || (Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '');
  if (!was || (first && first < was.first)) waitingRows.set(k, { first });
}
const holds_update = [];
const holdKind = h => String(h.reason || '').replace(/https?:\/\/\S+/g, '').split(/[:(.]/)[0].trim();
const groupable = h => h.stage === 'filter' && h.job_link && !/^Another role at .* is active/i.test(h.reason || '') && !/^\(/.test(h.company || '');
const groups = new Map(), holds = [];
for (const h of allHolds) {
  if (h.stage === 'not scored' && h.job_link && waitingRows.has(canonUrl(h.job_link))) {
    const w = waitingRows.get(canonUrl(h.job_link));
    holds_update.push({ ...h, reason: `${h.reason} (waiting since ${w.first || CFG.today})`, link_key: canonUrl(h.job_link) });
    continue;
  }
  if (!groupable(h)) { holds.push(h); continue; }
  const k = normName(h.company) + '|' + holdKind(h);
  if (!groups.has(k)) { groups.set(k, [h]); holds.push(h); } else groups.get(k).push(h);
}
const GROUP_MAX = 1900;   // a Reason cell stays readable (out_holds keeps 2000 characters)
for (const [k, list] of groups) {
  if (list.length < 2) continue;
  const i = holds.indexOf(list[0]);
  const titles = [...new Set(list.map(h => h.role).filter(Boolean))];
  let reason = `${holdKind(list[0])}: ${list.length} roles (${titles.join('; ')}). ${list[0].reason.replace(/https?:\/\/\S+/g, '').trim()} Links: `;
  const links = [...new Set(list.map(h => h.job_link))];
  const kept = [];
  for (const l of links) { if ((reason + kept.join(' ') + ' ' + l).length > GROUP_MAX) break; kept.push(l); }
  reason += kept.join(' ') + (kept.length < links.length ? ` (and ${links.length - kept.length} more)` : '');
  holds[i] = { ...list[0], role: `${list.length} roles`, reason };
}
const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const st = intake.stats || {};
const disc = st.discovery || {};
// Serper: every search this run made. Discovery is counted from its own node (it ran even when nothing was kept).
const discSearches = safe('Serper Discovery', n => n.all().length) || disc.discovery_searches || 0;
const llmCalls = sum(companies, c => c.stats.llm_calls) + sum(rowResults, r => r.llm_calls) + (disc.llm_calls || 0);
const credits = Math.round((sum(rowResults, r => r.hunter_credits) + sum(hunterPeople, p => p.returned)) * 10) / 10;
// score-v25: Groq's daily budget. This run's tokens (from each reply's usage), today's total, and the roles left unscored at
// the model limit; one "(model limit)" Holds row when roles waited, or when a Run Now started past warn_share of the allowance
const GBo = groqBudget();
const limitedRoles = holds.filter(h => h.stage === 'scoring' && /model limit/.test(h.reason)).length;
{ const gh = groqLimitHold(GBo, limitedRoles, CFG.trigger); if (gh) holds.push(gh); }
if (lightRun() || backlogRun()) alumni_searches.length = 0;   // 27 Nov 2026 pm: no alumni search in a light run
const run = {
  // 27 Nov 2026 pm: a light run's Runs row says so in its Run ID ("...-light")
  run_id: lightRun() ? CFG.run_id.replace(/-live$/, '-light') : CFG.run_id, date: CFG.started ? xlDateTime(CFG.started) : today, mode: CFG.mode,   // date and start time
  targets_total: st.targets_total || 0, targets_due: st.targets_due || 0, skipped_recent: st.skipped_recent || 0, skipped_parked: st.skipped_parked || 0,
  suppressed_companies: st.suppressed_companies || 0, duplicates: st.duplicates || 0, deferred_by_cap: st.deferred_by_cap || 0,
  job_links_in: st.job_links_in || 0, job_links_already_handled: st.job_links_already_handled || 0,
  discovery_searches: discSearches, discovery_found: disc.discovery_kept || 0, discovery_new_companies: discResearched.filter(c => discAdd(c) && !c.role_first).length + (intake.targets_new || []).length,   // score-v23: discovery's own (role-first companies are not counted here)
  companies_in: st.companies_in || 0,
  with_fresh_roles: companies.filter(c => c.stats.has_roles).length,
  fresh_roles: sum(companies, c => c.stats.fresh_roles),
  already_in_pipeline: sum(companies, c => c.stats.already_in_pipeline),
  roles_scored: sum(companies, c => c.stats.roles_scored),
  tier_a: sum(companies, c => c.stats.tier_a), tier_b: sum(companies, c => c.stats.tier_b),
  pipeline_rows: pipeline_rows.length,
  contact_found: pipeline_rows.filter(r => r['Contact Name']).length,
  hunter_lookups: rowResults.filter(r => r.hunter_lookup).length, hunter_domain_searches: domainSearches, contacts_from_hunter_fallback: (hunterFb.extra || []).length,
  outreach_rows: outreach_rows.length,
  ready_email: outreach_rows.filter(t => t.Channel === 'Email').length,
  ready_linkedin_only: outreach_rows.filter(t => t.Channel === 'LinkedIn').length,
  targets_updated: targets_update.length, targets_added: targets_new.length,
  holds: holds.length,
  llm_calls: llmCalls, llm_fallbacks: (disc.llm_fallbacks || 0) + sum(companies, c => c.stats.llm_fallbacks) + sum(rowResults, r => r.llm_fallbacks || 0),
  serper_searches: sum(companies, c => c.stats.serper_searches) + discSearches + (safe('Serper Verify People', n => n.all().length) || 0) + (CFG.write_enabled ? alumni_searches.length : 0),
  hunter_credits_est: credits,
  hunter_credits_left: (hunterAccount() || {}).left ?? '',
  serper_credits_left: '',   // filled below: the balance at the start of the run less this run's searches
  runtime_sec: Math.round((Date.now() - CFG.started_ms) / 1000),
  groq_tokens: GBo.run, groq_tokens_day: GBo.day, groq_limited: limitedRoles, groq_fallback_tokens: groqFallbackRunTokens(), gemini_requests: slotRunUse('gemini').calls,   // C3: Gemini requests this run (its free tier allows about 20 a day)   // score-v25: Groq tokens (this run, today so far) and roles left at the model limit
  sponsor_register: spOnOut && /^\d{4}-\d{2}-\d{2}$/.test(SPF.register.date || '') ? xlDate(SPF.register.date) : '',   // sponsor-v1: the register copy used (Dashboard warns after 7 days)
  nl_register: ((r => r && /^\d{4}-\d{2}-\d{2}$/.test(r.read_on || '') ? xlDate(r.read_on) : '')(safe('NL Sponsor', n => n.first().json.nl_register))),   // score-v42: the day the IND register copy was last read (Dashboard warns after 7 days)
  // Batch C: the job sources (Sources Done): roles each found, Apify's month, JSearch's month, broken sources
  ...Object.fromEntries(['src_li_alert', 'src_indeed_alert', 'src_gulftalent_alert', 'src_naukrigulf_alert', 'src_bayt_alert', 'src_apify_li', 'src_apify_indeed', 'src_jsearch',
    'src_li_search', 'src_new_roles', 'src_duplicates', 'li_pages', 'apify_usd_month', 'jsearch_month', 'sources_broken', 'indeed_fallback']
    .map(k => [k, ((safe('Sources Done', n => n.first().json.run) || {})[k]) ?? ''])),
  // score-v22: Apify's details actor now runs after Intake (Role Details): its cost is added to the month
  model: `score: ${CFG.llm.score.map(k => CFG.llm.providers[k].model).join(' > ')}; draft: ${CFG.llm.draft.map(k => CFG.llm.providers[k].model).join(' > ')}`,
  prompt_version: CFG.prompt_version
};
// Runs rows an earlier run could not save: kept in Holds (stage "runs", the row after "Data: "); added now unless
// Runs already has that run_id
const runIds = new Set(readRows('Read Runs').map(r => cellOf(r, 'run_id')));
const runs_backfill = [];
for (const h of CFG.dry_run ? [] : readRows('Read Holds').filter(r => lc(cellOf(r, 'Stage')) === 'runs')) {   // live runs only (dry runs write the test copy)
  const txt = cellOf(h, 'Reason'), at = txt.indexOf('Data: ');
  let row = null; try { row = JSON.parse(txt.slice(at + 6)); } catch (e) { row = null; }
  if (at < 0 || !row || !row.run_id || runIds.has(row.run_id) || row.run_id === run.run_id) continue;
  runIds.add(row.run_id); runs_backfill.push(row);
}
// score-v12: Shortlisted rows the daily board check found gone from their board (Expired Rows writes them)
const expired = ((CFG.board_check || {}).mark_expired ? (safe('Board Check', n => n.first().json.expired) || []) : []).slice();
// score-v30: the open check (LinkedIn Pages): a closed Shortlisted row -> Expired (score-v32, every closed case) with a Notes
// line (Expired Updates, only while Status is still Shortlisted); an Applied or later row -> "Posting closed <date>" in Notes once
const OCr = safe('LinkedIn Pages', n => n.first().json.open_check) || null;
const posting_closed = [];
// 27 Nov 2026 pm2 (A2): a pick whose company's own board could not be read today loses its APPLY TODAY mark, with a Notes line
const pickUnread = ((CFG.board_check || {}).mark_expired ? (safe('Board Check', n => n.first().json.pick_unread) || []) : []).filter(u => !expired.some(e => String(e.id) === String(u.id)));
for (const u of pickUnread) posting_closed.push({ id: u.id, note: u.note });
if (OCr) {
  for (const c of OCr.closed || []) if (!expired.some(e => String(e.id) === String(c.id)))
    expired.push({ id: c.id, company: c.company, role: c.role, status: c.status, note: `${c.status} ${CFG.today}: ${c.where}, set by agent (open check).` });
  for (const c of OCr.posting_closed || []) posting_closed.push({ id: c.id, note: `Posting closed ${CFG.today}: ${c.where} (open check; Status unchanged).` });
  const nc = OCr.not_checked || [];
  holds.push(holdRow('(open check)', '', 'open check', `Open check: ${(OCr.checked || []).length} rows rechecked, ${(OCr.closed || []).length + (OCr.posting_closed || []).length} closed `
    + `(${[...(OCr.closed || []).map(c => `${c.company} (ID ${c.id}) -> ${c.status}: ${c.where}`), ...(OCr.posting_closed || []).map(c => `${c.company} (ID ${c.id}) posting closed, Status unchanged: ${c.where}`)].join('; ') || 'none'}), `
    + `${OCr.open || 0} still open. ${OCr.li_skipped ? OCr.li_skipped + '. ' : ''}Routes: LinkedIn ${(OCr.routes || {}).linkedin || 0}, company page ${(OCr.routes || {}).company_page || 0}, company page after LinkedIn stopped ${(OCr.routes || {}).fallback || 0}, own board ${(OCr.routes || {}).board || 0}, careers page ${(OCr.routes || {}).careers_page || 0}; ${OCr.unchecked_rows || 0} rows not checked. Picks: ${(OCr.pick_routes || []).map(x => `${x.company} (ID ${x.id}): ${x.route}`).join('; ') || 'none'}. Not checked (picks and pick candidates): ${nc.length ? nc.map(x => `${x.company} (ID ${x.id}): ${x.why}`).join('; ') : 'none'}.`.slice(0, 1900), ''));
}
// 20 Nov 2026: an Expired row with a Notes line Muiz wrote (not the agent's words) is flagged in the morning summary email
{ const pById = new Map(readRows('Read Pipeline').map(r => [String(cellOf(r, 'ID')), r]));
  for (const e of expired) { const r = pById.get(String(e.id)); const own = r ? ownNoteOf(cellOf(r, 'Notes')) : ''; if (own) e.own_note = own; } }
{ const du = Number(((intake.role_details) || {}).usd) || 0;
  if (du && run.apify_usd_month !== '' && Number.isFinite(Number(run.apify_usd_month))) run.apify_usd_month = Math.round((Number(run.apify_usd_month) + du) * 100) / 100; }
{ const sa = safe('Serper Account', n => n.first().json) || {}; const bal = Number(sa.balance);
  run.serper_credits_left = Number.isFinite(bal) && sa.balance !== '' && sa.balance != null ? Math.max(0, bal - run.serper_searches) : ''; }
// Batch C: Pipeline rows already there whose LinkedIn posting the sources found (only the LinkedIn URL cell is written)
const li_links = (safe('Sources Done', n => n.first().json.li_links) || []);
// ---------- Daily picks (Batch E, apply-v1) ----------
// The best Shortlisted, not-applied rows (this run's new ones and the ones already there) get "APPLY TODAY (n): ..." in
// Next Action; ranks 1 to picks get a "Pack:" line in Notes. New rows carry it in their own cells; rows already there are
// written cell by cell (Expired Updates, only while Status is still what this run read). picks_file is for the pack task.
const DP = CFG.daily_picks || {};
let picks = [], pick_updates = [], picks_file = null, fit_updates = [], pick_stats = null;
if (DP.enabled && !backlogRun()) {   // 2 Dec 2026 (Part G): the evening backlog run makes no picks
  const dayOf = v => { const ms = toMs(v); return Number.isFinite(ms) ? Math.floor((ms - XL_EPOCH) / 86400000) : 0; };
  const spon = new Map();
  const sectorOfCo = new Map();   // 27 Nov pm2: a consulting target's GRC/compliance titles are never picks (consulting_skip_words)
  const dreamCo = new Set();   // C9 (2 Dec 2026): a Target Companies row marked dream (Notes or Status) is exempt from the company limit
  for (const t of readRows('Read Target Companies')) { spon.set(normName(cellOf(t, 'Company')), cellOf(t, 'Hires Expats / Sponsors?')); sectorOfCo.set(normName(cellOf(t, 'Company')), cellOf(t, 'Sector'));
    if (/\bdream\b/i.test(cellOf(t, 'Notes') + ' ' + cellOf(t, 'Status'))) dreamCo.add(normName(cellOf(t, 'Company'))); }
  for (const t of [...targets_update, ...targets_new]) if (t && t.Company && t['Hires Expats / Sponsors?'] !== undefined) spon.set(normName(t.Company), clean(t['Hires Expats / Sponsors?']));
  const gone = new Set(expired.map(e => String(e.id)));
  const rowOf = (r, isNew) => ({ id: cellOf(r, 'ID') || r.ID, company: cellOf(r, 'Company'), role: cellOf(r, 'Role'), track: cellOf(r, 'Track'),
    market: cellOf(r, 'Market'), tier: cellOf(r, 'Tier'), fit: Number(cellOf(r, 'Fit Score')), posted: dayOf(cellOf(r, 'Posted Date')),
    added: dayOf(cellOf(r, 'Date Added')), status: cellOf(r, 'Status'), applied: cellOf(r, 'Applied Date'), salary: cellOf(r, 'Salary (as listed)'),
    next: isNew ? String(r['Next Action'] || '') : String(r['Next Action'] == null ? cellOf(r, 'Next Action') : r['Next Action']),
    notes: isNew ? String(r.Notes || '') : String(r.Notes == null ? cellOf(r, 'Notes') : r.Notes),
    board_unread: pickUnread.some(u => String(u.id) === String(cellOf(r, 'ID') || r.ID)),
    sponsor: spon.get(normName(cellOf(r, 'Company'))) || '', sector: sectorOfCo.get(normName(cellOf(r, 'Company'))) || '', dream: dreamCo.has(normName(cellOf(r, 'Company'))), is_new: isNew, src: r });
  // 20 Nov 2026: a row whose job text the agent does not have (not scored this run, nothing in pick_texts.json) is not marked
  // APPLY TODAY: four rows became picks on 20 Nov with no saved text. The next candidate takes its place.
  const PTK = safe('Pick Texts Known', n => n.first().json) || { ok: false, lens: {} };
  const minC = Number(DP.jd_min_chars || 600);
  const thisRun = new Map(roles.map(x => [x.job_link, String(x.jd_text || x.description || '').length]));
  // 27 Nov 2026: candidates re-scored at the start of the run from their posting's text (Rescore Done): ok = has its text now
  const RS = new Map(((safe('Rescore Done', n => n.first().json) || {}).rescored || []).map(x => [String(x.id), x]));
  const rsNote = clean((safe('Rescore Done', n => n.first().json) || {}).note || '');
  const textOf = (r, isNew) => {
    const link = isNew ? r['Job Link'] : cellOf(r, 'Job Link'), id = String(isNew ? r.ID : cellOf(r, 'ID'));
    if ((thisRun.get(link) || 0) >= minC) return true;
    if (RS.has(id)) return RS.get(id).ok === true;
    if (!PTK.ok) return undefined;   // no store read: nothing is left out for this reason
    return (PTK.lens['id:' + id] || 0) >= minC || (!!link && (PTK.lens['link:' + canonUrl(link)] || 0) >= minC);
  };
  // 27 Nov 2026 pm: a row scored again from its posting is ranked on its new fit and tier, and they are written to its cells (fit_updates)
  const rsFit = id => { const x = RS.get(String(id)); return x && x.stage === 'scoring' && x.fit !== '' && x.fit != null && Number.isFinite(Number(x.fit)) ? x : null; };
  const withRs = o => { const x = rsFit(o.id); return x && !fitSetByMe(o.notes) ? { ...o, fit: Number(x.fit), tier: x.tier || o.tier } : o; };
  for (const r of pipeRead) {
    const id = String(cellOf(r, 'ID')), x = rsFit(id);
    if (!x || gone.has(id) || fitSetByMe(cellOf(r, 'Notes'))) continue;   // B4: "Fit set by me": never changed
    const fitOld = clean(cellOf(r, 'Fit Score')), tierOld = clean(cellOf(r, 'Tier')), fitNew = Number(x.fit), tierNew = clean(x.tier || tierOld);
    if (String(fitOld) === String(fitNew) && tierOld === tierNew) continue;
    fit_updates.push({ id, fit_old: fitOld, fit_new: fitNew, tier_old: tierOld, tier_new: tierNew,
      note: `Re-scored from posting ${CFG.today}: ${fitOld || 'none'} -> ${fitNew}` + (tierOld !== tierNew ? ` (Tier ${tierOld || 'none'} -> ${tierNew})` : '') + '.' });
  }
  const all = [...pipeRead.filter(r => !gone.has(String(cellOf(r, 'ID')))).map(r => withRs({ ...rowOf(r, false), has_text: textOf(r, false) })), ...pipeline_rows.map(r => ({ ...rowOf(r, true), has_text: textOf(r, true) }))];
  const res = dailyPicks(all, xlDate(CFG.today));
  const noText = all.filter(r => r.has_text === false && pickWhy(r, xlDate(CFG.today), DP.fill_min_fit) === 'no job text');
  const rsList = [...RS.values()], rsOk = rsList.filter(x => x.ok), rsBad = rsList.filter(x => !x.ok);
  const rsLine = rsList.length ? ` Re-scored from the posting: ${rsList.length} (${rsOk.length} passed${rsOk.length ? ': ' + rsOk.map(x => `${x.company} ID ${x.id} fit ${x.fit}`).join(', ') : ''}; `
    + `${rsBad.filter(x => x.stage === 'fetch').length} not fetched, ${rsBad.filter(x => x.stage === 'text check').length} held by a text check, ${rsBad.filter(x => x.stage === 'scoring').length} below the pick rules`
    + (rsBad.length ? ': ' + rsBad.slice(0, 8).map(x => `${x.company} ID ${x.id} (${x.stage}: ${x.why})`).join('; ') : '') + ').' : (rsNote ? ` Re-score: ${rsNote}.` : '');
  if (noText.length || rsList.length) holds.push(holdRow('(daily picks)', '', 'daily picks', (noText.length ? `Not marked APPLY TODAY (no job text, or the re-score failed; skipped today): `
    + noText.slice(0, 15).map(r => `${r.company} (ID ${r.id}, fit ${r.fit})`).join('; ') + (noText.length > 15 ? ' ...' : '') + '. The next rows took their places; check these yourself if they interest you.' : 'Every pick had its job text.') + rsLine, ''));
  // candidates' texts are kept too (pick_texts.json), so a row can become a pick on a later day
  const cand_texts = pipeline_rows.filter(r => String(r.Tier) === String(DP.tier || 'A') && Number(r['Fit Score']) >= Number(DP.fill_min_fit || DP.min_fit || 85))
    .map(r => ({ id: r.ID, job_link: r['Job Link'], company: r.Company, role: r.Role, jd: String((roles.find(x => x.job_link === r['Job Link']) || {}).jd_text || '').slice(0, Number(DP.jd_chars || 20000)) }))
    .filter(x => x.jd.length >= minC);
  for (const x of rsList) cand_texts.push({ id: x.id, job_link: x.link, company: x.company, role: x.role, jd: x.ok ? String(x.jd || '') : '',
    rescore: { date: CFG.today, ok: !!x.ok, fit: x.fit == null ? '' : x.fit, why: x.why || '' } });
  for (const c of res.changes) {
    if (c.is_new) { const r = pipeline_rows.find(x => String(x.ID) === String(c.id)); if (r) { r['Next Action'] = c.next; r.Notes = c.notes; } }
    else pick_updates.push({ id: c.id, rank: c.rank, drop_final: !!c.drop_final, note_add: c.note_add || '' });
  }
  pick_stats = { candidates: res.ranked.length, target: res.target, need: res.need, filled_80_84: res.filled.length, blocked: res.blocked.map(r => ({ id: r.id, company: r.company })) };
  if (res.ranked.length < res.need || res.blocked.length) holds.push(holdRow('(daily picks)', '', 'daily picks', `Candidates: ${res.ranked.length} of ${res.need} wanted (target ${res.target}${runFocus() ? ', ' + runFocus() + ' focus' : ''}; `
    + `${intake.stats && intake.stats.topup_rounds ? intake.stats.topup_rounds + ' top-up round(s)' : 'no top-up round'}; ${res.filled.length} filled from 80-84)`
    + (res.blocked.length ? `. Company limit (${(DP.company_limit || {}).max || 2} in ${(DP.company_limit || {}).days || 30} days): ${res.blocked.map(r => `${r.company} (ID ${r.id})`).join(', ')}` : '') + '.', ''));
  const outByPid = new Map();
  for (const o of readRows('Read Outreach')) outByPid.set(String(cellOf(o, 'Linked Pipeline ID')), o);
  for (const o of outreach_rows) outByPid.set(String(o['Linked Pipeline ID']), o);
  const roleByLink = new Map(roles.map(x => [x.job_link, x]));
  picks = res.ranked.map(p => {
    const r = p.src, link = cellOf(r, 'Job Link'), o = outByPid.get(String(p.id)) || null, role = roleByLink.get(link) || {};
    return { rank: p.rank, provisional: !!p.provisional, backup: !p.provisional, filled_80_84: !!p.filled, posted_days_ago: p.days_ago, id: p.id, company: coName(p.company), role: p.role, track: p.track, market: p.market,
      fit: p.fit, tier: p.tier, posted: p.posted ? xlToIso(p.posted) : '', added: p.added ? xlToIso(p.added) : '', new_today: p.is_new,
      job_link: link, apply_link: cellOf(r, 'Apply Link') || link, linkedin_link: cellOf(r, 'LinkedIn URL'), cv_version: cellOf(r, 'CV Version'),
      salary: cellOf(r, 'Salary (as listed)'), sponsor: p.sponsor, pack: p.pack || '', pack_new: !!p.pack_new,
      contact: o ? { name: cellOf(o, 'Name'), role: cellOf(o, 'Their Role'), linkedin: cellOf(o, 'LinkedIn Profile'), email: cellOf(o, 'Email'),
        note_ready: !!cellOf(o, 'LinkedIn Note (draft)'), email_ready: !!cellOf(o, 'Email / InMail (draft)'),
        note: String(cellOf(o, 'LinkedIn Note (draft)') || ''), date_sent: cellOf(o, 'Date Sent') ? 'yes' : '' } : null,   // 19 Nov 2026: notes.md for Prompt 2
      status: p.status,
      tailor: /tailored/i.test(String(cellOf(r, 'CV Version') || '')),   // 19 Nov 2026: CV Version Tailored = a tailored CV, whatever the rank; otherwise the master CV the row names
      jd: String(role.jd_text || role.description || (RS.get(String(p.id)) || {}).jd || '').slice(0, Number(DP.jd_chars || 20000)) };   // Picks File fills carried-over picks from pick_texts.json
  });
  picks_file = { date: CFG.today, run_id: CFG.run_id, mode: CFG.mode || '', market_focus: runFocus() || 'All markets', target: res.target, candidates_wanted: res.need,
    tailor_top_n: Number(DP.tailor_top_n || 10), company_limit_blocked: pick_stats.blocked, picks, skipped_no_text: noText.map(r => ({ id: r.id, company: r.company, role: r.role, fit: r.fit })), cand_texts };
}
// 2 Dec 2026: Runs columns for Market focus (B3), the candidate list (C8), the budget guard (C1), the backlog (E) and stopped runs (A1)
run.mode = backlogRun() ? 'backlog' : run.mode;
run.market_focus = runFocus() || 'All markets';
run.apps_target = appsTarget();
run.candidates = pick_stats ? pick_stats.candidates : '';
run.filled_80_84 = pick_stats ? pick_stats.filled_80_84 : '';
run.topup_rounds = st.topup_rounds || 0;
run.deferred_by_budget = companies.filter(c => c.budget_deferred).length;
run.backlog_never = st.backlog_never ?? '';
run.backlog_overdue = st.backlog_overdue ?? '';
run.note = [CFG.power === 'battery' ? 'started on battery' : '', runFocus() ? runFocus() + ' focus' : ''].filter(Boolean).join('; ');
return [{ json: { write: CFG.write_enabled, pick_stats, out_follow: F.out_follow, alumni_searches: CFG.write_enabled ? alumni_searches : [], expired, posting_closed, li_links, pick_updates, fit_updates, picks, picks_file, followups, pipeline_rows, outreach_rows, targets_update, targets_new, hold_rows: holds, holds_update: CFG.write_enabled ? holds_update : [], run_row: run, runs_backfill } }];
