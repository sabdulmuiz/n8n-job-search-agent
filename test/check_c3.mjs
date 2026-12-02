// Checks the Batch C3 rules (score-v26, outreach-v15), outside n8n, on made-up companies and people: roles past
// max_postings join the waiting list, Apify Indeed one country a run at its real cost, the checks made before choosing
// (Dutch written in Dutch, nationals-only titles, years in words), a company called Visa keeps its draft greeting, short
// role titles and the draft's length budget, recruitment agencies, manager titles, contact titles, sponsor names
// (P.L.C., a "not found" entry looked up again), sector guesses and Gemini's daily request cap.  Usage: node test/check_c3.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-17T07:45:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-17', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-17'; C.dry_run = false;
const HELP = read('_helpers.js') + '\n' + read('_careers.js') + '\n' + read('_sources.js');
const helpers = (cfg, nodes = {}) => new Function('$', HELP + `\nreturn { languageCheck, yearsIn, srcTextCheck, shortRole, agencyWhy, consultingManager, seniorityPoints, contactTeamWhy,
  sponsorFullKey, sectorOf, slotUsable, geminiToday, CONTACT_HR };`)(n => { if (n === 'Config') return one(cfg); if (n in nodes) return items(nodes[n]); throw new Error('node not run: ' + n); });
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const items = arr => ({ first: () => ({ json: arr[0] }), all: (a, i) => (i ? [] : arr.map(j => ({ json: j }))), last: () => ({ json: arr[arr.length - 1] }) });
const H = helpers(C);
const run = async (file, nodes, input = [{}], cfg = C) => {
  const s = read(file).replace('//@helpers', read('_helpers.js')).replace('//@careers', read('_careers.js')).replace('//@sources', read('_sources.js'));
  return (await new AsyncFn('$', '$input', '$runIndex', s)(n => { if (!(n in nodes) && n !== 'Config') throw new Error('node not run: ' + n); return items(n === 'Config' ? [cfg] : nodes[n]); },
    items(input), 0)).map(i => i.json);
};
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

// ---- 1. roles past max_postings join the waiting list ----
{
  const mk = i => ({ company: `Co ${i}`, title: 'Revenue Operations Analyst', location: 'Dubai, UAE', market: 'UAE', links: [`https://jobs.example/${i}`], link: `https://jobs.example/${i}`,
    description: 'x'.repeat(400), date_ms: NOW - i * 3600e3, date_trusted: true, found_by: ['Apify LinkedIn'], sources: ['apify_li'] });
  const merged = Array.from({ length: 5 }, (_, i) => mk(i));
  const cfg = { ...C, sources: { ...C.sources, max_postings: 3 } };
  const nodes = { 'Plan Sources': [{ plan: { state: { waiting: [] } } }], 'LinkedIn Pages': [{ merged, stats: {} }], 'Read Pipeline': [] };
  const sd = (await run('sources_done.js', nodes, [{}], cfg))[0];
  ok(sd.discovered.length === 3 && sd.overflow.length === 2 && sd.overflow.every(o => o.waiting_since === '2026-11-17' && o.date_ms), 'Sources Done: 3 passed on, the 2 past max_postings kept with the day they were found');
  const back = (await run('sources_done.js', { ...nodes, 'Plan Sources': [{ plan: { state: { waiting: sd.overflow } } }], 'LinkedIn Pages': [{ merged: [], stats: {} }] }, [{}], cfg))[0];
  ok(back.discovered.length === 2 && back.stats.waiting_back === 2, 'next run: the 2 waiting roles come back while within freshness_days');
  const old = (await run('sources_done.js', { ...nodes, 'Plan Sources': [{ plan: { state: { waiting: [{ ...sd.overflow[0], date_ms: NOW - 9 * 864e5 }] } } }], 'LinkedIn Pages': [{ merged: [], stats: {} }] }, [{}], cfg))[0];
  ok(old.discovered.length === 0, 'a waiting role older than freshness_days does not come back');
}
// sources_state_file: the waiting list is Intake's roles first, then the overflow, one copy each
{
  const out = await (async () => {
    const s = read('sources_state_file.js').replace('//@helpers', read('_helpers.js'));
    const nodes = { 'Sources Done': [{ state: {}, overflow: [{ link: 'https://jobs.example/a', company: 'A', title: 't' }, { link: 'https://jobs.example/b', company: 'B', title: 't' }] }],
      'Role Details Done': [{ _intake: { role_first: { waiting: [{ link: 'https://jobs.example/b', company: 'B', title: 't' }, { link: 'https://jobs.example/c', company: 'C', title: 't' }] } } }] };
    const cfg = { ...C, sponsor_check: { ...C.sponsor_check, files_dir: '/tmp/x' } };
    return new Function('$', '$input', 'Buffer', s)(n => n === 'Config' ? items([cfg]) : items(nodes[n]), items([{}]), Buffer);
  })();
  const st = JSON.parse(Buffer.from(out[0].binary.data.data, 'base64').toString());
  ok(JSON.stringify(st.waiting.map(w => w.company)) === JSON.stringify(['B', 'C', 'A']), `waiting list: Intake's roles, then the overflow, no repeats (got ${st.waiting.map(w => w.company)})`);
}

// ---- 2. Apify Indeed: one country a run, UK, UAE and Saudi Arabia in turn, at the real cost ----
{
  const I = C.sources.apify.indeed;
  ok(I.countries_per_run === 1 && I.est_usd_per_run >= 0.03 && JSON.stringify(Object.keys(I.countries)) === JSON.stringify(['UK', 'UAE', 'Saudi Arabia']) && I.days === 3,
    'Indeed: one country a run (UK, UAE, Saudi Arabia in turn), 3-day window, about $0.033 a run');
  ok(I.est_usd_per_run * 31 <= C.sources.apify.budgets.indeed + 0.05, 'Indeed: one run a day fits the $1.00 a month budget');
}

// ---- 3. checks before choosing ----
ok(H.languageCheck('Goede beheersing van zowel Nederlands als Engels').required[0]?.language === 'Dutch'
  && H.languageCheck('Je spreekt en schrijft vloeiend Nederlands.').required[0]?.language === 'Dutch'
  && H.languageCheck('Je hebt een uitstekende beheersing van zowel de Nederlandse als de Engelse taal.').required[0]?.language === 'Dutch', 'Dutch requirements written in Dutch are required');
ok(!H.languageCheck('Kennis van het Nederlands is een pré.').required.length && H.languageCheck('Kennis van het Nederlands is een pré.').preferred[0]?.language === 'Dutch', '"Nederlands is een pré" is preferred, not required');
ok(!H.languageCheck('Fable Nederland B.V. is a data company. Fluent English required.').required.length, '"Nederland" in a company name is not a language requirement');
const nat = t => H.srcTextCheck({ title: t, description: '' }, 'UAE');
ok(nat('Assistant Manager - Credit MIS and Analytics (UAE National)')?.key === 'nationals only' && nat('SQL Business Analyst (Saudi National)')?.key === 'nationals only'
  && nat('Digital Analytics Officer - UAE Nationals Only')?.key === 'nationals only' && !nat('Business Analyst'), 'nationals-only titles are held before choosing, even with no text');
ok(H.yearsIn('What You Bring: Five or more years of experience in Marketing Operations.').n === 5 && H.yearsIn('Requirements: three to five years of experience in analytics.').n === 3
  && H.yearsIn('3 or more years experience required.').n === 3 && H.yearsIn('We have been around for five or more years.').n === 0, 'years written in words: "five or more years", "three to five years"');
ok(H.srcTextCheck({ title: 'Marketing Operations Manager', description: 'About the role. ' + 'We build cameras. '.repeat(20) + 'What You Bring: Five or more years of experience in Marketing Operations.' }, 'UK')?.key === 'years',
  'role-first: "Five or more years" is held before choosing');

// ---- 4. drafts: a company called Visa keeps its greeting ----
{
  const note = "Hi Ruth, I've applied for the Business Analyst Consultant role at Visa Labs. The role's focus on data analytics stood out to me. I delivered 12 forecasts for 400 leads. Could I send you my CV directly?";
  const reply = { choices: [{ message: { content: JSON.stringify({ linkedin_note: note, email_subject: '', email_body: '', inmail_subject: 'Business Analyst Consultant at Visa Labs', inmail_body: note }) } }] };
  const p = { llm_ok: true, llm_response: reply, company: 'Visa Labs', role: 'Business Analyst Consultant', market: 'UK', tier: 'A', track: 'BA', contact_name: 'Ruth Jones', contact_role: 'Director, Data Analytics',
    linkedin_url: 'https://www.linkedin.com/in/ruth-jones-1', draft_ask: 'Could I send you my CV directly?', variant_id: 1, channel: 'linkedin', want_inmail: true, team_verified: false,
    proof_point: 'Delivered 12 forecasts for 400 leads.', profile_text: 'Delivered 12 forecasts for 400 leads. data analytics business analyst', allowed_text: note, outreach_type: 'Hiring team', holds: [] };
  const o = (await run('parse_draft.js', {}, [p]))[0].row_result.outreach_row || {};
  ok(/^Hi Ruth, I've applied for the Business Analyst Consultant role at Visa Labs\./.test(o['LinkedIn Note (draft)'] || ''), 'a company named with a visa word: the greeting and the "I applied" line stay');
  const p2 = { ...p, company: 'Fable Bank', llm_response: { choices: [{ message: { content: JSON.stringify({ linkedin_note: "Hi Ruth, I applied for the Analyst role at Fable Bank. I will need visa sponsorship. Could I send you my CV directly?", inmail_subject: 'x', inmail_body: 'Hi Ruth. Could I send you my CV directly?' }) } }] } };
  const o2 = (await run('parse_draft.js', {}, [p2]))[0].row_result.outreach_row || {};
  ok(!/visa/i.test(o2['LinkedIn Note (draft)'] || 'visa'), 'a sentence about visa sponsorship is still removed');
}

// ---- 8. short role titles and the length budget ----
ok(H.shortRole('GTM Retention at VC backed Fashion Tech scaleup (£45-55k base, ~£70k OTE)') === 'GTM Retention' && H.shortRole('MEIAT - V.I.E. - Business Analyst') === 'Business Analyst'
  && H.shortRole('Change Business Analyst.CXC - Lean Practice.41.Client Experience and Conduct Group') === 'Change Business Analyst' && H.shortRole('Account Executive - £40,000 + OTE') === 'Account Executive'
  && H.shortRole('Revenue Operations Analyst') === 'Revenue Operations Analyst' && H.shortRole('Financial Analyst - Operations') === 'Financial Analyst - Operations',
  'short role titles: no salary, brackets, client or internal codes');
{
  const p = { company: 'Fable Bank', role: 'GTM Retention at VC backed Fashion Tech scaleup (£45-55k base)', market: 'UK', tier: 'A', track: 'GTM', contact_name: 'Lucas Smith', contact_role: 'RevOps Lead', contact_rung: 'role-first search', variant_id: 1, channel: 'linkedin', description: 'Own the CRM.' };
  const b = (await run('build_draft_prompt.js', {}, [p]))[0];
  const u = b.llm_body.messages[1].content;
  ok(b.role_short === 'GTM Retention' && /LENGTH: the LinkedIn note must be at most 270 characters/.test(u) && /everything between them must fit in \d+ characters/.test(u) && !/ROLE: GTM Retention at VC/.test(u),
    'draft prompt: the short role title and a character budget from the start');
}

// ---- 5. recruitment agencies ----
ok(/agency/.test(H.agencyWhy('Jumpstart', 'GTM Retention at VC backed Fashion Tech scaleup', '')) && /title names a client/.test(H.agencyWhy('Fable Talent', 'GTM Retention at VC backed Fashion Tech scaleup', ''))
  && /company name/.test(H.agencyWhy('Northwind Recruitment', 'Business Analyst', '')) && /posting says/.test(H.agencyWhy('Fable', 'Business Analyst', 'Our client is a leading bank in Dubai.'))
  && /posting says/.test(H.agencyWhy('Fable', 'Business Analyst', 'We are recruiting on behalf of our fintech client.')), 'agency postings: known agency, agency words, a client in the title, "our client is", "on behalf of"');
ok(!H.agencyWhy('Fable Consulting', 'Business Analyst', "We help our clients grow. You will understand our client's needs and our clients are banks."), '"our clients" and "our client\'s needs" at a consultancy are not an agency');
{
  const s = { company: 'Northwind Recruitment', domain: '', market: 'UK', tracks: ['BA'], sector: '', holds: [], postings: [
    { title: 'Business Analyst', url: 'https://jobs.example/uk1', location: 'London, UK', description: 'Requirements: SQL. 2 years of experience in analytics.', posted_ms: NOW - 864e5, date_trusted: true, job_id: 'uk1' }] };
  const fp = (await run('filter_postings.js', { 'Sponsor Finish': [{ by_company: {} }] }, [s]).catch(e => [{ err: e.message }]))[0];
  ok((fp.holds || []).some(h => /Recruitment agency: employer unknown/.test(h.reason)), 'UK agency posting: held "Recruitment agency: employer unknown"' + (fp.err ? ` (${fp.err})` : ''));
}

// ---- 6. manager titles ----
{
  const sp = t => H.seniorityPoints(t, NaN, 25);
  ok(sp('SAP Analytics Cloud Planning Manager').cap_b === true && !sp('Account Manager').cap_b && !sp('Product Manager').cap_b && sp('Senior Data Analyst').cap_b === true,
    'manager titles with no years: Tier B at most; account manager and product manager unchanged');
  ok(H.consultingManager('SAP Analytics Cloud Planning Manager', 'Consulting', 'Join our team.') === 'Manager level: usually 5+ years.' && !H.consultingManager('SAP Analytics Cloud Planning Manager', 'Fintech', '')
    && !H.consultingManager('Account Manager', 'Consulting', '') && !H.consultingManager('Business Analyst', 'Consulting', ''), 'consulting targets: a plain Manager title is held "Manager level: usually 5+ years"');
}

// ---- 7. contact titles ----
{
  const w = (h, t = 'Business Analyst', tr = 'BA') => H.contactTeamWhy(h, t, tr);
  ok(/not a hiring contact/.test(w('Naina R - Senior Sales Associate Cartier')) && /not a hiring contact/.test(w('Boutique Manager at Fable')), 'retail floor and store titles are never a contact');
  ok(/names no function/.test(w('Ruth Jones - Director - Fable')) && !w('Ruth Jones - Director, Data Analytics - Fable'), 'a bare "Director" needs a function word that matches the role');
  ok(!w('Fatima Q - Senior HCM Specialist - Fable') && H.CONTACT_HR.test('Senior HCM Specialist') && !w('Juri G - Head of Data at Fable') && /not the role's team/.test(w('Lee K - Marketing Manager - Fable')),
    'HR and HCM titles pass as recruiter-type; "Head of Data" fits a BA role; marketing does not');
  const b = (await run('build_draft_prompt.js', {}, [{ company: 'Fable', role: 'Data Analyst', market: 'UAE', tier: 'A', track: 'BA', contact_name: 'Fatima Q', contact_role: 'Senior HCM Specialist', contact_rung: 'role-first search (picked by code)', variant_id: 1, channel: 'linkedin', description: '' }]))[0];
  ok(b.outreach_type === 'Recruiter', 'an HCM specialist goes in as Recruiter, not Hiring team');
}

// ---- 9. sponsor names ----
ok(H.sponsorFullKey('NORTHWIND TRADING P.L.C.') === H.sponsorFullKey('Northwind Trading Plc') && H.sponsorFullKey('ACME U.K. LIMITED') === H.sponsorFullKey('Acme UK Ltd')
  && H.sponsorFullKey('HARBOUR U.K. LIMITED') === H.sponsorFullKey('Harbour UK Limited'), 'sponsor names: P.L.C. = Plc, U.K. = UK, Ltd = Limited');
{
  const s = read('sponsor_match.js');
  ok(/missStale/.test(s) && /not_found_days/.test(s) && C.sponsor_check.companies_house.not_found_days === 7, 'a "not found" Companies House entry is looked up again after 7 days, or when ch_names changed');
}

// ---- 10. sector guesses ----
ok(/^Fintech|^Payments/i.test(H.sectorOf('Fable Pay is a payments company for SMEs. ' + 'x '.repeat(500) + 'You will use AI tools.')) && !/^AI/.test(H.sectorOf('Fable Pay is a payments company for SMEs. ' + 'x '.repeat(500) + 'You will use AI tools.')),
  'sector: the company opening decides; one "AI" in the job text does not');
ok(!/Gap between/.test(H.sectorOf('There is a gap between business and technology that you will close. ' + 'x '.repeat(500))), 'sector: a phrase about the job is not the company');

// ---- 11. Gemini: drafts only, a daily request cap ----
ok(JSON.stringify(C.llm.score) === '["groq"]' && JSON.stringify(C.llm.discover) === '["groq"]' && C.llm.draft.includes('gemini'), 'Gemini is used for drafts only');
const G = C.llm.providers.gemini;
ok(G.max_tokens >= 8000 && G.extra.reasoning_effort === 'low' && G.daily_requests === 18, 'Gemini: larger answer budget, low thinking, 18 requests a day');
{
  const runs = n => [{ date: 46343 + 0.3, gemini_requests: n }];   // 17 Nov 2026
  const hist = k => Array.from({ length: k }, (_, i) => ({ llm_hist: [{ slot: 'gemini', t: 1000 + i, tok: 100 }] }));
  const H1 = helpers(C, { 'Read Runs': runs(10), 'Check Draft Reply': hist(3) });
  const H2 = helpers(C, { 'Read Runs': runs(16), 'Check Draft Reply': hist(2) });
  ok(H1.geminiToday() === 13 && H1.slotUsable('gemini') && H2.geminiToday() === 18 && !H2.slotUsable('gemini') && H2.slotUsable('groq'), 'Gemini is left out once today\'s requests reach 18 (Runs rows plus this run)');
  // the count starts at midnight Pacific (13:00 PKT in November): at 12:45 PKT on 17 Nov, a 16 Nov 13:30 PKT run counts and a 16 Nov 09:36 one does not;
  // at 13:30 PKT on 17 Nov, that morning's 07:12 run no longer counts
  const rows = [{ date: 46342.4, gemini_requests: 5 }, { date: 46342 + 13.5 / 24, gemini_requests: 4 }, { date: 46343.3, gemini_requests: 3 }];
  const H3 = helpers(C, { 'Read Runs': rows });
  const C4 = { ...C, started_ms: Date.parse('2026-11-17T08:30:00Z') };
  const H4 = helpers(C4, { 'Read Runs': [...rows, { date: 46343 + 13.6 / 24, gemini_requests: 2 }] });
  ok(H3.geminiToday() === 7 && H4.geminiToday() === 2, `Gemini's daily count resets at midnight Pacific (13:00 PKT), not at our midnight (${H3.geminiToday()}, ${H4.geminiToday()})`);
}
console.log(fails ? `FAILED (${fails})` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
