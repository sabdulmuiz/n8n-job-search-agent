// Checks the execution output of an end-to-end test run against expected behaviour,
// including that every row written fits the workbook's tables (sample-data/workbook_schema.json).
import fs from 'node:fs';
import os from 'node:os';
const [file, mode] = process.argv.slice(2);
const raw = fs.readFileSync(file, 'utf8');
const exec = JSON.parse(raw.slice(raw.indexOf('{')));
const schema = JSON.parse(fs.readFileSync(new URL('../sample-data/workbook_schema.json', import.meta.url)));
const rd = (exec.data || exec).resultData;
const runs = rd.runData;
const out = n => (runs[n] ? runs[n].at(-1).data.main[0].map(i => i.json) : []);
const allOut = n => (runs[n] || []).flatMap(r => ((r.data || {}).main || [[]])[0] || []).map(i => i.json);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const cols = key => [...schema[key].columns, ...schema[key].agent_columns];
const sameCols = (rows, key) => rows.every(r => JSON.stringify(Object.keys(r).sort()) === JSON.stringify(cols(key).sort()));
const XL = d => Math.round((Date.UTC(...new Date(Date.now() - d * 86400000).toISOString().slice(0, 10).split('-').map((x, i) => i === 1 ? x - 1 : +x)) - Date.UTC(1899, 11, 30)) / 86400000);
const todayOk = v => Math.abs(v - XL(0)) <= 1;   // the workflow's time zone may be a day ahead of UTC

ok(!rd.error, 'workflow finished without error' + (rd.error ? ': ' + rd.error.message : ''));
const run = out('Add to Runs')[0] || {};
ok(sameCols(out('Add to Runs'), 'runs'), 'Runs row has exactly the RunsTbl columns');
{ const m = String(run.run_id).match(/T(\d\d)(\d\d)/), frac = m ? (Number(m[1]) * 60 + Number(m[2])) / 1440 : -1;
  ok(typeof run.date === 'number' && todayOk(Math.floor(run.date)) && Math.abs((run.date - Math.floor(run.date)) - frac) < 1e-5,
    `Runs date carries the start time (${m ? m[1] + ':' + m[2] : '?'}), so the Dashboard's Last run shows it`); }
{ const wf = JSON.parse(fs.readFileSync(new URL('../workflow/job_search_agent.json', import.meta.url), 'utf8'));
  const upd = wf.nodes.find(n => n.name === 'Update Target Companies'), conn = (wf.connections['Targets Range'] || {}).main || [[]];
  ok(upd.parameters.useRange === true && /\$\('Targets Range'\)/.test(upd.parameters.range) && conn[0].some(c => c.node === 'Target Updates')
    && (out('Targets Range')[0] || {}).address === "'Target Companies'!A1:Q23",
    'Target Companies update uses TargetsTbl\'s own range (not the used range down to row 2000)'); }
if (mode === 'empty') {
  ok(run.companies_in === 0 && run.skipped_recent === 1, 'nothing due: a Runs row is still written');
  ok(!runs['Loop Companies'] && !runs['Add to Pipeline'] && !runs['Update Target Companies'], 'no company loop, no Pipeline rows, no Target Companies updates');
  console.log(JSON.stringify(run)); process.exit(fails ? 1 : 0);
}
const ctlDone = out('Control Done')[0] || {};
ok(ctlDone.go === true && !ctlDone.control_write && !ctlDone.control_hold && !runs['Write Control'] && !runs['Add Paused Run']
  && (mode === 'live' ? (out('Read Control')[0] || {}).address === 'Dashboard!G2:L3' && ctlDone.market_focus === '' && ctlDone.apps_target === 15 && ctlDone.trigger === 'schedule' : ctlDone.why === 'editor run'),
  mode === 'live' ? 'control table read (Agent On): the run goes ahead, nothing written to it' : 'dry run: the control table is ignored');
ok(mode === 'live' ? (runs['Hunter Account'] || []).length === 1 && run.hunter_credits_left === 500 : !runs['Hunter Account'] && run.hunter_credits_left === '',
  mode === 'live' ? 'Hunter account checked once (free) at the start; credits left in the Runs row' : 'dry run: no Hunter account call');
const pipe = out('Add to Pipeline'), outreach = out('Add to Outreach'), upd = out('Update Target Companies'), added = out('Add to Target Companies');
const holds = out('Add to Holds').map(h => ({ company: h.Company, role: h.Role, stage: h.Stage, reason: h.Reason, job_link: h['Job Link'], date: h.Date }));
const by = c => pipe.find(r => r.Company === c) || {};
const reach = c => outreach.find(r => r.Company === c) || {};
const tc = c => upd.find(r => r.Company === c) || {};
const hold = (c, stage) => holds.find(h => h.company === c && h.stage === stage) || {};
const reason = (c, stage) => hold(c, stage).reason || '';
const reasons = (c, stage) => holds.filter(h => h.company === c && h.stage === stage).map(h => h.reason).join(' || ');
const llmRuns = Object.keys(runs).filter(k => /^LLM: /.test(k)).reduce((a, k) => a + runs[k].length, 0);

// --- the workbook: rows fit the tables
ok(pipe.length === 14, `14 Pipeline rows (3 from the role-first path), one per role that passed (${pipe.map(r => r.Company).join(', ')})`);
ok(sameCols(pipe, 'pipeline') && sameCols(outreach, 'outreach') && sameCols(added, 'targets') && sameCols(out('Add to Holds'), 'holds'), 'Pipeline, Outreach, new Target Companies and Holds rows have exactly their tables\' columns');
ok(upd.every(r => cols('targets').every(c => c in r)), 'Target Companies updates are full rows (no column left out)');
const isLink = v => /^https?:\/\/\S+$/.test(v);
ok(pipe.every(r => isLink(r['Job Link']) && isLink(r['Apply Link'])) && outreach.every(r => isLink(r['LinkedIn Profile'])),
  'Job Link, Apply Link and LinkedIn Profile are plain URLs (no formula Excel could copy into other rows)');
ok(!added.concat(upd).some(r => Object.values(r).some(v => /^=/.test(String(v)))), 'no formulas in Target Companies');
ok(pipe.map(r => r.ID).join() === '8,9,10,11,12,13,14,15,16,17,18,19,20,21', 'IDs continue from the highest Pipeline ID (7)');
ok(pipe.every(r => r.Status === 'Shortlisted' && todayOk(r['Date Added']) && r['Follow-up Due'] === schema.pipeline.calculated['Follow-up Due'] && r['Days Since Applied'] === schema.pipeline.calculated['Days Since Applied']),
  'Shortlisted, Date Added as an Excel date, formula columns get the table formulas');
ok(pipe.every(r => r['Applied Date'] === '' && r['Outreach Date'] === '' && r['Interview Date'] === ''), 'your dates (applied, outreach, interview) are left empty');
ok(pipe.every(r => ['A', 'B'].includes(r.Tier) && (r.Tier === 'A' ? r['CV Version'] === 'Tailored' : r['CV Version'] === (/product analyst/i.test(r.Role) && r.Track === 'PRODUCT' ? 'BA' : r.Track))), 'CV Version: Tailored for Tier A, the track\'s own master CV for Tier B (a product analyst uses BA)');
ok(outreach.every(r => r['Follow-up Due'] === schema.outreach.calculated['Follow-up Due'] && r['Date Sent'] === '' && r['LinkedIn Note (draft)'].length <= 300 && r['LinkedIn Note (draft)'].trim() !== ''),
  'Outreach: formula column set, Date Sent empty (nothing is sent), notes within 300 characters');
ok(outreach.every(r => r['Linked Pipeline ID'] === (pipe.find(p => p.Company === r.Company && p['Contact Name'] === r.Name) || {}).ID), 'each Outreach row links to its role\'s Pipeline ID');
ok(outreach.every(r => r.Channel === 'Email' ? r['Email / InMail (draft)'].startsWith('Subject:') : (r['Email / InMail (draft)'] === '' || r['Email / InMail (draft)'].startsWith('InMail\n'))), 'email drafted only for the Email channel; LinkedIn rows hold an InMail or nothing');
ok(holds.every(h => typeof h.date === 'number' && 'job_link' in h), 'Holds rows: Excel dates and a Job Link column');
// --- gates
ok(by('Mirage Data')['Fit Score'] === 85 && by('Mirage Data').Tier === 'A', 'code sums the rubric (Mirage 85, model claimed 90)');
const dune = by('Dune Ledger');
ok(dune.Tier === 'B' && dune['Contact Name'] === 'Noura Al Harbi' && !reach('Dune Ledger').Name && /master CV/.test(dune['Next Action']), 'Tier B (60+): in Pipeline with its contact, no draft (draft_tiers = A)');
ok(/Skip: fit 59 < 60/.test(reasons('Low Fit', 'fit gate')), 'fit gate: under 60 held as Skip');
ok(/nationals_only/.test(reason('Falcon Analytics', 'eligibility')) && /years_required: 6\+ \(max 3\)/.test(reason('Dune Ledger', 'eligibility')), 'keyword blockers: nationals only, years required (max 3)');
ok(!holds.some(h => h.company === 'Thames Metrics' && h.stage === 'eligibility') && /only Google's snippet/.test(reason('Thames Metrics', 'check yourself')), 'search fallback posting found; "right to work in the UK" is not a sponsorship blocker (kept, then "check yourself" from the snippet)');
ok(/Date unknown/.test(reason('Falcon Analytics', 'filter')), 'updated-only date held as date unknown');
// score-v23: Holds hygiene: Falcon's two "Date unknown" roles are one row, with both titles and links
{ const fd = holds.filter(h => h.company === 'Falcon Analytics' && h.stage === 'filter' && /^Date unknown/.test(h.reason));
  ok(fd.length === 1 && fd[0].role === '2 roles' && /Business Intelligence Analyst; Insights Analyst|Insights Analyst; Business Intelligence Analyst/.test(fd[0].reason)
    && /jobs\/104/.test(fd[0].reason) && /jobs\/106/.test(fd[0].reason), 'Holds: repeated filter reasons at one company are one row per run (Role "2 roles", every link in Reason)'); }
// --- Target Companies cadence
ok(/Deferred Co/.test(reason('(batch)', 'intake')), 'daily cap: the overdue re-check researched most recently (E: oldest first) waits');
ok(run.suppressed_companies === 2 && run.duplicates === 1 && run.skipped_recent === 1 && run.skipped_parked === 1, 'Suppression + Rejected company skipped, duplicate merged, Parked row skipped; Gate Co (researched 2 days ago, no new role) waits');
// daily board check (score-v12): Fresh Co was researched 2 days ago, but its board has a new matching role
const bcheck = (allOut('Board Check')[0] || {});
ok((bcheck.hot || []).some(h => h.companies.includes('Fresh Co')) && !(bcheck.hot || []).some(h => h.companies.includes('Recent Co')) && bcheck.boards_checked === 11, 'board check (Pinpoint and SmartRecruiters included): a new matching role on Fresh Co\'s board (Recent Co\'s 9-day-old role is not new)');
ok(((bcheck.hot || []).find(h => h.companies.includes('Fresh Co')) || {}).roles.map(r => r.title).join('|') === 'Business Analyst'
  && (bcheck.skipped || []).some(x => /^Recent Co \(active role, Pipeline ID 5\)/.test(x)) && /left alone: .*Recent Co \(active role/.test(hold('(board check)', 'intake').reason || ''),
  'B4: German-speaker and AMER titles do not count as new roles; Recent Co (active role ID 5) is left alone and the summary says so');
ok(holds.some(h => h.company === 'Fresh Co' && /years_required: 5\+/.test(h.reason)) && holds.some(h => h.company === '(board check)' && /^Board check: \d+ boards read in [\d.]+ s/.test(h.reason)), 'board check: Fresh Co researched in full (its role held for 5+ years); one Holds line sums up the check');
// score-v20: careers sites. Harbour Data's Workday site (no ATS board) has a new matching role 2 days old; the senior one is
// not counted. Gate Co's iCIMS site shows a bot check: the board check lists it and its row becomes "Google only".
{ const harbour = (bcheck.hot || []).find(h => h.companies.includes('Harbour Data')) || { roles: [] };
  ok(harbour.roles.map(r => r.title).join('|') === 'Revenue Operations Analyst' && bcheck.careers_read >= 1
    && (bcheck.careers_blocked || []).some(b => b.companies.includes('Gate Co')) && /careers sites: \d+ of \d+ read .*blocked the agent \(now Google only: Gate Co\)/.test(hold('(board check)', 'intake').reason || ''),
    'score-v20: the board check reads careers sites (Harbour Data\'s Workday role is new; Gate Co\'s iCIMS site blocked the agent)');
  const hp = allOut('Parse Jobs').find(x => x.company === 'Harbour Data') || {}, hs = (hp.careers_status || [])[0] || {};
  ok(hs.platform === 'workday' && hs.status === 'ok' && (hp.postings || []).some(x => x.title === 'Revenue Operations Analyst' && /^workday:harbour\.wd5\/Harbour_Careers:/.test(x.job_id || '') && x.posted_ms && x.date_source === 'workday.startDate' && /harbour\.wd5\.myworkdayjobs\.com\/.*R-4401/.test(x.url || '')),
    'score-v20: research reads Harbour Data\'s Workday site (job ID, link with the job ID, exact posted date from the details)');
  const gate = allOut('Target Updates').find(u => u.Company === 'Gate Co') || {};
  ok(gate['Careers Platform'] === 'Google only' && /^blocked \d{4}-\d\d-\d\d: iCIMS careers-gateco\.icims\.com$/.test(gate['Careers Board'] || ''), 'score-v20: Gate Co\'s row: Careers Platform "Google only", Careers Board says why'); }
const expU = allOut('Expired Updates').filter(x => x.address !== 'Y2'); // Y2: the LinkedIn URL cell (Batch C, checked below)
ok(expU.length === 2 && expU[0].address === 'O2' && expU[0].values[0][0] === 'Expired' && expU[1].address === 'X2' && /^Found by the agent\nExpired \d{4}-\d\d-\d\d: no longer on the company's board \(job ID greenhouse:recentco:650\)/.test(expU[1].values[0][0]) && allOut('Mark Expired').length === 3,
  'Expired: Shortlisted ID 5 is gone from its board (job ID 650): Status and Notes cells written through Graph');
// C1: follow-up drafts (only the Follow-up (draft) cell is written; finished rows get none)
{ const fu = allOut('Follow-up Updates'), fh = hold('(follow-ups)', 'follow-up');
  ok(fu.length === 1 && fu[0].address === 'Z2' && /^Hi Dana, following up on my earlier note\. (?:.+ )?Would a short call next week work for you\?\n/.test(fu[0].values[0][0]) && allOut('Write Follow-ups').length === (mode === 'live' ? 1 : fu.length)
    && /Dana Reed \(Old Bank Co\)/.test(fh.reason || '') && !/Sami Noor|Lena Ross|Hana Yusuf/.test(fh.reason || ''),
    'C1: a follow-up draft for the unfinished row sent 8 days ago (Dana Reed, cell Z2); none for a closed role, a reply, a "Don\'t send" row, or a note sent 2 days ago'); }
// C3: alumni. At most 2 searches, Tier A companies only; Desert Fintech's Dubai graduate is kept (the one in Kuala Lumpur is not);
// a company with no one gets a Holds row whose Job Link is the alumni page searched for that company
{ const searches = allOut('Alumni Searches'), ah = allOut('Add Alumni Holds'), ao = allOut('Add Alumni Outreach');
  const tierA = new Set(pipe.filter(r => r.Tier === 'A').map(r => r.Company));
  const mir = searches.some(a => a.company === 'Desert Fintech');
  ok(searches.length >= 1 && searches.length <= 2 && searches.every(a => tierA.has(a.company) && /^site:linkedin\.com\/in \("Example University" OR "University of Example"( OR "Example Business School" OR "EBS")?\) "/.test(a.q)
      && /Example Business School/.test(a.q) === ['UAE', 'Saudi Arabia', 'Qatar', 'Oman', 'Pakistan'].includes(a.market)) && ah.length === searches.length
    && sameCols(ao, 'outreach') && ao.length === (mir ? 1 : 0)
    && (!mir || (ao[0].Name === 'Omar Saleh' && !ao.some(x => /rami-aziz/.test(x['LinkedIn Profile'])) && ao[0].Type === 'Alumni' && /^Hi Omar, I'm a fellow Example University graduate/.test(ao[0]['LinkedIn Note (draft)']) && ao[0]['LinkedIn Note (draft)'].length <= 300
      && ao[0]['Linked Pipeline ID'] === by('Desert Fintech').ID && ao[0].Market === 'UAE' && ao[0]['Follow-up Due'] === schema.outreach.calculated['Follow-up Due']))
    && ah.filter(h => /^No alumni found/.test(h.Reason)).every(h => /people\/\?keywords=/.test(h['Job Link'])),
    `C3 alumni: ${searches.length} searches (Tier A only, max 2; second school only for UAE, KSA, Qatar, Oman, Pakistan)${mir ? '; Desert Fintech: Omar Saleh (Dubai) kept, the graduate shown in Kuala Lumpur and the Example Metropolitan one refused' : ''}; no-one found -> Holds with the alumni page`); }
ok(mode === 'live' ? run.serper_credits_left === 2000 - run.serper_searches : run.serper_credits_left === '', 'Serper balance (free call) less this run\'s searches in the Runs row');
ok(/Rejected/.test(reason('Turned Down Co', 'intake')), 'a company with a Rejected Pipeline row is not researched (its new link is held with the reason)');
ok(tc('Falcon Analytics').Status === 'Researched' && todayOk(tc('Falcon Analytics')['Last Researched']) && tc('Falcon Analytics')['Contact Found?'] === 'Yes', 'To research -> Researched, Last Researched today, Contact Found? Yes');
ok(tc('Mirage Data').Status === 'Applied' && tc('Quiet Co').Status === 'Contacted' && todayOk(tc('Quiet Co')['Last Researched']), 'Applied / Contacted rows keep their status; Last Researched updated');
ok(tc('Recent Co').Status === 'Researched' && tc('Recent Co')['Last Researched'] === XL(3), 'recently researched company with a new link: Last Researched unchanged');
ok(!upd.some(r => ['Muted Corp', 'Parked Co', 'Deferred Co'].includes(r.Company)), 'skipped and deferred companies are not updated');
// --- discovery and new Target Companies rows
const newTc = c => added.find(r => r.Company === c) || {};
ok((upd.find(r => r.Company === 'Desert Fintech') || {})['Company LinkedIn Name'] === 'Desert Fintech FZ-LLC' && added.every(r => r['Company LinkedIn Name'] === ''),
  'Company LinkedIn Name: the name exactly as the LinkedIn job page shows it; empty when no LinkedIn page was read');
ok(upd.filter(r => r.Company !== 'Desert Fintech').every(r => r['Company LinkedIn Name'] === ''), 'Company LinkedIn Name: not filled from a sign-in wall or another company\'s page');
const cedar = hold('Cedar Freight', 'check yourself');
ok(cedar.role === 'Business Analyst' && cedar.reason === "only Google's snippet could be read (no full description), open it in your browser" && /naukrigulf\/job\/77/.test(cedar.job_link)
  && !holds.some(h => h.company === 'Cedar Freight' && h.stage !== 'check yourself') && !added.some(r => r.Company === 'Cedar Freight') && !pipe.some(r => r.Company === 'Cedar Freight')
  && !allOut('Build Scoring Prompt').some(x => x.company === 'Cedar Freight'),
  'discovered role where only Google\'s snippet could be read: held as "check yourself" with the link, not scored, company not added');
ok(newTc('Wadi Pay').Status === 'Researched' && todayOk(newTc('Wadi Pay')['Last Researched']) && newTc('Gulf Retail Group').Status === 'Researched', 'discovered companies researched this run are added as Researched');
ok(newTc('Palm Analytics').Status === 'To research' && /palmanalytics\/jobs\/4099990003/.test(newTc('Palm Analytics')['Job Link']) && newTc('Palm Analytics')['Last Researched'] === '', 'a discovered company over the cap is added as To research, with its link');
const kestrel = pipe.find(r => r.Company === 'Kestrel Pay' && r.Role === 'Business Analyst') || {};
const kestrelSeen = allOut('Build Scoring Prompt').map(x => JSON.stringify(x)).join(' ');
ok(kestrel.Role === 'Business Analyst' && kestrel.Tier === 'B' && kestrel['Date Source'] === 'first seen by the agent' && todayOk(kestrel['Posted Date'])
  && kestrel['Salary (as listed)'] === 'SAR 15,000 to 18,000 per month' && /pinpointhq\.com\/en\/postings\/aaaaaaaa/.test(kestrel['Job Link']),
  'Pinpoint board read: role fresh when first seen ("first seen by the agent"), salary from the compensation fields');
ok(/What you will do: .*Power BI/.test(kestrelSeen) && /What we look for: SQL/.test(kestrelSeen) && !/99,999/.test(kestrelSeen),
  'Pinpoint description built from description, key responsibilities and skills (benefits left out)');
const kestrelFilter = allOut('Filter Postings').find(x => x.company === 'Kestrel Pay') || {};
ok((kestrelFilter.postings || []).map(p => p.title).sort().join() === 'Business Analyst,Business Analyst, Payments,Product Analyst' && (kestrelFilter.filter_counts || {}).already_held === 1 && (kestrelFilter.filter_counts || {}).off_location === 1 && !pipe.some(r => /dddddddd-4444/.test(r['Job Link'])) && !pipe.some(r => /cccccccc-3333/.test(r['Job Link'])) && tc('Kestrel Pay')['Careers Page'] === 'https://kestrelpay.pinpointhq.com',
  'Pinpoint posting already in Holds (60 days ago) is not processed again; "Remote/Serbia" read as Serbia (outside my markets)');
const kRemote = pipe.find(r => r.Company === 'Kestrel Pay' && r.Role === 'Product Analyst') || {};
// one active role per company (score-v8): Kestrel Pay is a dream target in the test (2 roles); Recent Co has an active
// row (ID 5), and your Job Link there is still taken; no other company has two roles
ok(pipe.filter(r => r.Company === 'Kestrel Pay').length === 2 && pipe.some(r => r.Company === 'Recent Co') && Object.values(pipe.reduce((a, r) => ((a[r.Company] = (a[r.Company] || 0) + 1), a), {})).filter(n => n > 1).length === 1,
  'one active role per company: a dream target keeps 2; your Job Link is taken even with an active row');
ok(kRemote.Market === 'Other' && /^(New \(24h\)\. )?Limited to Belgrade: check you can work from Pakistan\./.test(kRemote.Notes || '') && !/Remote, listed/.test(kRemote.Notes || '') && !/only: check/.test(kestrel.Notes || ''),
  'fully remote Pinpoint role listed with a city outside my markets: scored as Market Other, with a note to check you can work from Pakistan');
const flagNote = (kRemote.Notes || '').split('Check yourself (model flagged, not a blocker): ')[1] || '';
ok(/related field/.test(flagNote) && /fraud analytics/.test(flagNote) && /No visa sponsorship/.test(flagNote) && /Looker/.test(flagNote) && !/2-4 years/.test(flagNote)
  && !holds.some(h => h.role === 'Product Analyst' && h.stage === 'eligibility'),
  'model flags that are not blockers (degree, type of experience, no sponsorship on a remote role) go to Notes; years within the cap are met');
const payHold = hold('Kestrel Pay', 'eligibility');
ok(payHold.role === 'Business Analyst, Payments' && /language: German required \("Fluent German is required"\)/.test(payHold.reason) && /years: 5\+ required \(max 3\)/.test(payHold.reason) && /clearance: "National security clearance is required"/.test(payHold.reason) && !/Finance/.test(payHold.reason)
  && !pipe.some(r => /ffffffff-6666/.test(r['Job Link'])),
  'blocker flags (a language I do not speak, more years than my cap, a security clearance) hold the role; a degree flag does not');
const falconPick = allOut('Score & Gates').find(x => x.company === 'Falcon Analytics') || {};
ok(by('Falcon Analytics')['Contact Name'] === 'Layla Haddad' && (falconPick.candidates || []).some(c => /Yusuf Rahman/.test(c.title)),
  'two contacts pass: the role\'s own function (Head of Analytics) is ranked above a more senior neighbouring team (Head of Data Platform) the model listed first');
// InMail: Tier A contacts with no verified email also get an InMail in Email / InMail (draft)
const liOnly = outreach.filter(r => r.Channel === 'LinkedIn');
const withIm = liOnly.filter(r => /^InMail\nSubject: .+\n\n[\s\S]+/.test(r['Email / InMail (draft)'] || ''));
const noor = outreach.find(r => r.Name === 'Noor Desert') || {};
ok(liOnly.length > 1 && withIm.length === liOnly.length && withIm.every(r => r['Email / InMail (draft)'].split('\n')[1].length <= 209 && r['Email / InMail (draft)'].length <= 1900 + 230 && /\(connection note, and an InMail in Email \/ InMail \(draft\)\)/.test(r.Notes))
  && outreach.filter(r => r.Channel === 'Email').every(r => /^Subject: /.test(r['Email / InMail (draft)'])),
  `InMail drafted for every LinkedIn-only Tier A contact (${withIm.length} of ${liOnly.length}), labelled InMail; email contacts get an email instead`);
ok(withIm.every(r => /^[\x00-\x7F]*$/.test(r['Email / InMail (draft)'])) && withIm.filter(r => r.Name !== 'Noor Desert').every(r => / opening - a quick question/.test(r['Email / InMail (draft)'])), 'InMail in plain characters (a long dash becomes " - ")');
ok(noor['LinkedIn Note (draft)'] && /^InMail\nSubject: Business Analyst role at Desert Fintech\n\nHi Noor,\n\nI applied for the Business Analyst role at Desert Fintech\./.test(noor['Email / InMail (draft)'] || '') && noor['Email / InMail (draft)'].length <= 1900 + 40
  && /InMail \(the model's was \d+ characters\): draft built from template, after 2 requests to shorten it\./.test(noor.Notes || ''),
  'InMail still over 1,900 characters after two requests to shorten it: built from the template (the note is kept); Notes say "draft built from template"');
const imPrompt = allOut('Build Draft Prompt').find(x => x.want_inmail);
ok(imPrompt && /about 120 words and at most 1700 characters/.test(imPrompt.llm_body.messages[1].content) && /under 200 characters/.test(imPrompt.llm_body.messages[1].content),
  'draft prompt asks for the InMail: subject under 200 characters, about 120 words, at most 1,700 characters (limit 1,900)');
// auto-fill: one Google search per company with an empty Domain or Careers Page, once per company
const afSearches = allOut('Auto-fill Check').filter(x => x.autofill_q);
const upd1 = c => upd.find(r => r.Company === c) || {};
ok(afSearches.length === 5 && upd1('Page Co')['Careers Page'] === 'https://www.page-co.example/careers' && /Careers Page filled by agent: check/.test(upd1('Page Co').Notes || '')
  && upd1('Cove Co')['Website Domain'] === 'cove.example' && upd1('Cove Co')['Careers Page'] === 'https://boards.greenhouse.io/cove' && /Careers Page and Website Domain filled by agent: check/.test(upd1('Cove Co').Notes || ''),
  `auto-fill: ${afSearches.length} searches (cap 5); confirmed Careers Page and Domain written with "filled by agent: check" in Notes`);
const parsed = c => allOut('Parse Jobs').find(x => x.company === c) || {};
ok(parsed('Cove Co').guessed_board_ok === 'https://boards.greenhouse.io/cove' && (parsed('Cove Co').autofill || {}).careers === 'https://careers.cove.example/'
  && (parsed('Thames Metrics').ats_notes || []).filter(n => /^(greenhouse|lever|ashby|workable|smartrecruiters|pinpoint)\//.test(n)).length === 6,
  'a job board the agent reads (guessed, jobs name the company) is preferred over the own-site careers page; an own-site Careers Page never stops the board guesses');
ok(upd1('Number Co')['Careers Page'] === 'https://boards.greenhouse.io/numberco' && (parsed('Number Co').ats_notes || []).some(n => /^greenhouse\/numbers: found by auto-fill, but its postings do not name the company \(not used\)/.test(n))
  && by('Number Co').Role === 'Analytics Associate' && !pipe.some(r => /numbers-ltd/.test(r['Job Link'])) && !holds.some(h => h.company === 'Number Co' && h.stage === 'auto-fill'),
  'auto-fill: a job board whose postings do not name the company is not used; the guessed board the agent reads fills the Careers Page instead');
ok(/^Not filled: Website Domain \(the search found nothing\)/.test(hold('Sand Dunes Co', 'auto-fill').reason || '') && !upd1('Sand Dunes Co')['Website Domain'],
  'auto-fill: nothing confirmed, the fields stay empty and Holds says why');
ok(!afSearches.some(x => x.company === 'Quiet Co') && !holds.some(h => h.company === 'Quiet Co' && h.stage === 'auto-fill'),
  'auto-fill: a company searched before (an auto-fill row in Holds) is not searched again');
const guardOut = allOut('Run Guard')[0] || {};
ok(guardOut.go === true && guardOut.via_link === false && (runs['Reply to Link'] || []).length === 0 && /-(live|dry)$/.test(run.run_id),
  `run guard: ${guardOut.trigger} run goes ahead (${guardOut.why}); no reply to a link`);
const scorePrompt = allOut('Build Scoring Prompt').map(x => JSON.stringify(x.llm_body.messages)).join(' ');
ok(/CONTACT FUNCTION/.test(scorePrompt) && /- \S+: risk, analytics, data science/.test(scorePrompt) && /neighbouring team/.test(scorePrompt) && /contacts\\?": \[/.test(scorePrompt),
  'scoring prompt: prefer the role\'s own function and market, up to 3 contacts best first');
const draftSys4 = allOut('Build Draft Prompt').map(x => x.llm_body.messages[0].content)[0] || '';
ok(/full, natural sentences in the first person/.test(draftSys4) && /"as described"/.test(draftSys4) && /never a sentence without its subject/.test(draftSys4),
  'draft prompt: first person, full sentences, no filler such as "as described"');
ok(/Languages the candidate speaks: English, Urdu/.test(scorePrompt) && /never flag a degree/.test(scorePrompt) && /not eligibility: score it in the rubric/.test(scorePrompt),
  'scoring prompt: blocker types only, languages listed, degree and type of experience never flagged');
const thamesParse = allOut('Parse Jobs').find(x => x.company === 'Thames Metrics') || {};
ok((thamesParse.ats_notes || []).some(n => /smartrecruiters\/ThamesMetrics: no jobs listed/.test(n)) && (thamesParse.job_searches || []).some(j => j.purpose === 'fallback' && j.body.num === 10),
  'a guessed board that lists no jobs does not count as found: the careers-site search still runs');
const sahara = hold('Sahara Systems', 'check yourself');
const scoredSahara = allOut('Build Scoring Prompt').some(x => JSON.stringify(x).includes('Sahara Systems'));
ok(sahara.reason === 'job page blocked by a bot check, open it in your browser' && /gulftalent\/job\/9/.test(sahara.job_link) && !scoredSahara && !added.some(r => r.Company === 'Sahara Systems'),
  'job page behind a bot check: held as "check yourself" with its link, no model call, company not added to Target Companies');
ok(added.length > 0 && added.every(r => /\(agent: check\)$/.test(r.Sector || '')), 'every company discovery adds has a Sector (marked "agent: check")');
ok(added.filter(r => r.Status === 'Researched' && !/from job sources/.test(r.Notes)).length <= 4 && run.targets_added <= 10, 'discovery takes at most its places per run (max_companies_per_run; role-first companies are not counted)');
// score-v23: discovery_new_companies counts discovery's own companies; the ones the job sources added (role-first) are not discovery
{ const rfAddedN = added.filter(r => /^Added by the agent from job sources on /.test(r.Notes || '')).length;
  ok(run.discovery_searches > 0 && run.discovery_found === 9 && run.discovery_new_companies === run.targets_added - rfAddedN && run.targets_added === 7 && rfAddedN === 3,
    `discovery counts (${run.discovery_searches} searches, ${run.discovery_found} kept, ${run.discovery_new_companies} new from discovery + ${rfAddedN} from the job sources = ${run.targets_added} added)`); }
ok(pipe.some(r => /Tools named: [A-Za-z0-9 ,]+\.$/.test(r.Notes || '')) && pipe.every(r => !/Tools named/.test(r.Notes || '') || /Tools named: [^.]+\.$/.test(r.Notes)),
  'score-v18: Pipeline Notes end with the tools the posting names');
// Batch E (apply-v1): daily picks among this run's new rows (the fixture Pipeline has no Shortlisted Tier A rows of its own)
{ const marked = pipe.filter(r => /^PICK \(\d+\)/.test(r['Next Action'] || ''));   // 2 Dec 2026: provisional marks until the planner's review
  const ranks = marked.map(r => Number(r['Next Action'].match(/\((\d+)\)/)[1])).sort((a, b) => a - b);
  const B = out('Build Run Output')[0] || {};
  ok(marked.length > 0 && marked.length <= 10 && ranks.every((x, i) => x === i + 1) && marked.every(r => r.Tier === 'A' && Number(r['Fit Score']) >= 80 && r.Status === 'Shortlisted')
    && !marked.some(r => /Pack: private\/Applications/.test(r.Notes || '')) && /^APPLY TODAY/.test('') === false
    && (B.picks || []).filter(p => p.provisional).length === marked.length && (B.picks || []).every(p => p.jd && p.job_link && p.tailor === /tailored/i.test(p.cv_version || ''))
    && (B.picks_file || {}).target === 15 && run.candidates === (B.picks || []).length,
    `daily picks: ${marked.length} new rows marked PICK (1..${marked.length}) until the planner's review, Tier A, fit 80+ (85+ first); no Pack lines (packs follow the final list); candidates carry the description`); }
// 27 Nov 2026 (fix items 4, 8): Textless Co (ID 1, fit 95, no saved text, LinkedIn link only) is tried for a re-score, not fetched, and not marked
{ const B = out('Build Run Output')[0] || {}, RD = (out('Rescore Done')[0] || {}).rescored || [];
  const dh = holds.find(h => h.company === '(daily picks)') || {};
  ok(!(B.picks || []).some(p => String(p.id) === '1') && !(B.pick_updates || []).some(u => String(u.id) === '1')
    && RD.some(x => String(x.id) === '1' && x.ok === false && x.stage === 'fetch') && /Textless Co \(ID 1/.test(dh.reason || '') && /Re-scored from the posting/.test(dh.reason || ''),
    `picks: a candidate with no saved job text is re-scored first; one that cannot be fetched is not marked (${(dh.reason || 'no (daily picks) row').slice(0, 140)})`); }
// Batch E3: inbox tracking (writes on since 18 Nov): mail read only, matches planned and written cell by cell (live only)
{ const S = (out('Inbox Match')[0] || {}).summary || {};
  const read = allOut('Inbox Mail').map(m => m.id).sort().join(), wrote = allOut('Write Inbox Cells').length;
  ok(read === 'm1,m2,m3,m4' && S.matched && S.matched.map(m => m.type + ':' + (m.pipeline_id || m.company)).join() === 'confirmation:8,rejection:10,reply:6'
    && S.not_matched.length === 1 && S.write === (mode === 'live') && (mode === 'live' ? wrote === S.cells.length && wrote > 5 : !runs['Write Inbox Cells'])
    && S.cells.some(c => c.sheet === 'Target Companies' && c.value === 'Parked') && S.changes.some(l => /Pipeline 5 Recent Co: Outreach Date/.test(l)),
    `inbox: ${read} read (not a friend, not a job alert); ${(S.matched || []).length} matched, ${(S.not_matched || []).length} not matched; ${(S.cells || []).length} cell changes, ${wrote} written (${mode})`); }
// Batch E4: Outlook drafts (writes on since 18 Nov): Lena Park's verified email (Pipeline 8, Shortlisted) goes to Drafts on a live run; never sent
{ const P = (out('Outlook Draft Rows')[0] || {}).preview || {};
  const made = allOut('Create Outlook Draft'), marked = allOut('Mark In Drafts');
  ok((P.drafts || []).map(d => d.name).join() === 'Lena Park' && P.drafts[0].to === 'lena.park@harboranalytics.example' && P.drafts[0].subject === 'Revenue Operations Analyst role'
    && (mode === 'live' ? made.length === 1 && made[0].isDraft === true && marked.length === 1 : !runs['Create Outlook Draft'] && !runs['Mark In Drafts']),
    `Outlook drafts: ${(P.drafts || []).length} (${(P.drafts || []).map(d => d.name)}); ${made.length} created in Drafts, ${marked.length} Notes line (${mode}); nothing sent`); }
// Batch E5: the morning summary (live only), behind the hard check, to the mock mailbox's own address; none on a dry run
{ const sb = out('Summary Build')[0], sg = out('Summary Guard')[0] || {};
  ok(mode === 'live' ? !!sb && /^Job agent, \w{3} \d+ \w{3}: \d+ roles ready to apply \(target \d+\), \d+ new roles?, \d+ drafts?$/.test(sb.message.subject) && sg.url && /\/me\/sendMail$/.test(sg.url)
      && (runs['Send Summary'] || []).length === 1 && !(runs['Send Summary'][0].error) && sb.message.toRecipients.length === 1
    : !sb && !runs['Send Summary'],
    mode === 'live' ? `summary email: "${sb && sb.message.subject}" sent once, to the signed-in mailbox only` : 'summary email: none on a dry run'); }
const discQ = allOut('Build Discovery Searches').map(x => x.q || '');
ok(discQ.length === 12 && discQ.every(q => !/linkedin/i.test(q)) && discQ.filter(q => /site:jobs\.ashbyhq\.com/.test(q)).length === 8 && allOut('Build Discovery Searches').every(x => x.tbs === 'qdr:m'),
  `discovery: ${discQ.length} searches, none on LinkedIn; the board group searches Greenhouse, Ashby, Lever and Workable, past month`);
const wadiParse = allOut('Parse Jobs').find(x => x.company === 'Wadi Pay') || {};
const wadiPost = (wadiParse.postings || []).find(p => p.discovered) || {};
ok(/matched on greenhouse by job ID/.test(wadiPost.found_via || '') && wadiPost.date_source !== undefined && !/google/.test(wadiPost.date_source) && !pipe.some(r => r.Company === 'Wadi Pay')
  && /^Too old \(posted \d{4}-\d{2}-\d{2}\)/.test(reason('Wadi Pay', 'filter') || '') && (newTc('Wadi Pay')['Careers Page'] || '').includes('greenhouse.io/wadipay'),
  'discovered board role read from the board by job ID: the board\'s date (20 days) decides, not Google\'s ("2 days ago"); its board becomes the Careers Page');
ok(/no longer lists it/.test(reason('Mirage Data', 'find roles') || '') && /mirage\/jobs\/302/.test(hold('Mirage Data', 'find roles').job_link || ''),
  'a discovered board role the board no longer lists is held; Google\'s copy is not used');
const desert = by('Desert Fintech');
ok(desert.Tier === 'A' && desert['Found Via'] === 'your Job Link (LinkedIn page)' && /^linkedin page \("2 days ago"/.test(desert['Date Source']) && desert.Source === 'LinkedIn', 'LinkedIn Job Link read from the logged-out job page; Source LinkedIn');
ok(desert['Contact Name'] === 'Noor Desert' && /^named in the posting/.test(reach('Desert Fintech')['Contact Source']), 'LinkedIn "job poster" used as the contact');
ok(/^discovery .*matched on greenhouse/.test(by('Mirage Data')['Found Via'] || ''), 'discovery: a target\'s role matched to its own job board');
ok(/language: Arabic required \("Fluent Arabic is required for this role"\)/.test(reason('Gulf Retail Group', 'eligibility')) && /bayt/.test(hold('Gulf Retail Group', 'eligibility').job_link), 'discovery: Bayt page read (schema.org data) and its blocker caught');
// --- model slots and fallback
ok(/parse failed \(groq/.test(reason('Oasis Ops', 'scoring')) && !/gemini/.test(reason('Oasis Ops', 'scoring')), 'invalid JSON from Groq: held as parse failed; Gemini is not used for scoring (C3)');
ok(/score: openai\/gpt-oss-120b \(groq\).*draft: gemini/.test(by('Mirage Data')['Agent Version']), 'Groq 429 retried on Groq and scored; Groq bad draft -> Gemini drafted (C3: Gemini for drafts only); Agent Version shows both');
ok(/^score-v42\/outreach-v18; score: openai\/gpt-oss-120b \(groq\); draft: openai\/gpt-oss-120b \(groq\)/.test(by('Falcon Analytics')['Agent Version']), 'default (B5): Groq scores and drafts, Gemini is the fallback; prompt versions recorded');
ok(run.llm_calls === llmRuns && run.llm_fallbacks === 1, `LLM calls counted (${run.llm_calls}, ${run.llm_fallbacks} fallbacks)`);
// --- your Job Links and the Pipeline check
ok(run.job_links_in === 8 && run.job_links_already_handled === 1, `Job Links: ${run.job_links_in} in, ${run.job_links_already_handled} already in Pipeline`);
ok(/already in Pipeline/.test(reason('Quiet Co', 'filter')), 'a posting already in Pipeline is not scored again');
ok(/Skip: fit 59/.test(reason('Falcon Analytics', 'fit gate')) && hold('Falcon Analytics', 'fit gate').job_link === 'https://job-boards.greenhouse.io/falconanalytics/jobs/105',
  'Job Link on a duplicate row merged; a 30-day-old London posting you chose is still scored');
ok(/recentco\/jobs\/701/.test(by('Recent Co')['Job Link'] || '') && !JSON.stringify([pipe, holds]).includes('jobs/702'), 'recently researched company: only your new Job Link is scored (same title as a Pipeline row, different link)');
const page = by('Page Co');
ok(page['Found Via'] === 'your Job Link (page data)' && page.Tier === 'A' && page['Date Source'].startsWith('page.datePosted') && page.Source === 'Company site', 'company careers page read through its schema.org JobPosting data');
const dunes = by('Sand Dunes Co');
ok(/LinkedIn, Google snippet/.test(dunes['Found Via'] || '') && dunes.Role === 'GTM Engineer' && dunes.Market === 'Saudi Arabia', 'LinkedIn Job Link: title and location from Google');
const searches = allOut('Build Job Searches');
ok(searches.some(q => q.purpose === 'fallback' && q.body.q.startsWith('"Sand Dunes Co"') && q.body.q.includes('-site:linkedin.com')), 'LinkedIn careers page: fallback search uses the company name, not site:linkedin.com');
ok(holds.some(h => h.company === 'Low Fit' && h.stage === 'check yourself' && /^Scored from Google's snippet only \(fit \d+ < 60(; skills\/domain too low \(\d+\/45\))?\): the score may be low, check the posting$/.test(h.reason) && /indeed\/viewjob\?jk=abc12345/.test(h.job_link))
  && !holds.some(h => h.company === 'Low Fit' && h.stage === 'fit gate' && /indeed/.test(h.job_link)),
  'Indeed Job Link (page blocked) scored from Google\'s snippet; under 60 it is held as "check yourself" with the link, not a fit-gate Skip');
ok(/^Scored from Google's snippet only: the score may be low, check the posting\./.test(dunes.Notes || '') && !/snippet only/.test(by('Falcon Analytics').Notes || ''),
  'Job Link scored from Google\'s snippet: Notes say so; roles read in full do not');
const oryxState = allOut('Merge Details').find(x => x.company === 'Oryx Data');
ok(oryxState && oryxState.postings.some(p => p.ats === 'smartrecruiters' && p.description.length > 200), 'SmartRecruiters board read; description fetched from the posting');
// --- contacts and outreach
const recent = by('Recent Co');
ok(recent['Contact Name'] === 'Hana Yusuf' && /No draft: already in Outreach/.test(recent.Notes) && !reach('Recent Co').Name, 'recruiter named in the posting found; already in your Outreach tab, so not drafted again');
const numberHire = allOut('Collect Hiring Results').find(x => x.company === 'Number Co');
ok(numberHire && numberHire.candidates.some(c => c.handle === 'priya-nair-nc' && c.provided_by === 'posting') && !numberHire.need_next, 'LinkedIn link inside the posting: checked on Google, persona ladder not needed');
ok(/number not in the profile/.test(reason('Number Co', 'drafting')) && by('Number Co')['Contact Name'] === 'Priya Nair' && /No draft/.test(by('Number Co').Notes), 'draft with an invented number is held; the role stays in Pipeline');
ok(dunes['Contact Name'] === 'Rania Saleh' && !runs['Serper People Search 1'].some(r => JSON.stringify(r).includes('Sand Dunes')), "Contact's LinkedIn found through Google and used; persona ladder not needed");
ok(reach('Falcon Analytics').Type === 'Hiring manager' && reach('Sand Dunes Co').Type === 'Hiring team', 'Outreach Type from the contact (hiring manager / your Contact\'s LinkedIn)');
ok(outreach.some(r => /Reads almost the same as the note to/.test(r.Notes)), 'notes that read the same as an earlier one are flagged');
const ASKS = { Recruiter: { 1: "Happy to send a CV if you're working on anything similar.", 2: 'Are you working on any roles like this that I could be considered for?' },
  other: { 1: 'Would you be open to a 10-minute call this week?', 2: 'Could I send you my CV directly?' } };
ok(outreach.every(r => r['LinkedIn Note (draft)'].endsWith((ASKS[r.Type] || ASKS.other)[r['Ask Variant']] + '\nAlex')), 'the ask follows the company\'s Ask Variant (1 or 2) and the contact type');
ok(outreach.every(r => ['1', '2'].includes(String(r['Ask Variant']))), 'Ask Variant is 1 or 2');
const shortenReq = allOut('Pick Model (Draft)').map(x => x.llm_request || {}).find(q => (q.messages || []).length === 4 && /linkedin_note is/.test(q.messages[3].content)) || {};
const shortenMsg = ((shortenReq.messages || [])[3] || {}).content || '';
const omar = outreach.find(r => r.Name === 'Omar Page') || {};
ok(/is 3\d\d characters; the limit is 300/.test(shortenMsg) && /Shorten only the proof point/.test(shortenMsg) && /keep "Would you be open to a 10-minute call this week\?|keep "[^"]+" word for word/.test(shortenMsg)
  && omar['LinkedIn Note (draft)'] && omar['LinkedIn Note (draft)'].length <= 300 && /it fits my Power BI and SQL reporting work/.test(omar['LinkedIn Note (draft)']) && shortenMsg.includes(`keep "${(ASKS[omar.Type] || ASKS.other)[omar['Ask Variant']]}" word for word`),
  'LinkedIn note over 300 characters: asked once to shorten (length, limit, proof point only, ask kept), shortened note used');
ok(/^Hi Omar, I've seen/.test(omar['LinkedIn Note (draft)'] || '') && !outreach.some(r => /[\u2018\u2019\u201C\u201D\u2010\u2011]/.test(r['LinkedIn Note (draft)'] + r['Email / InMail (draft)'])),
  'drafts use plain characters (straight apostrophes, normal hyphens)');
const draftSys = (((allOut('Build Draft Prompt')[0] || {}).llm_body || {}).messages || [{}])[0].content || '';
ok(/one concrete detail from the posting about the role: a product, a main responsibility or the area it covers\. Never the company's mission/.test(draftSys) && /use PROOF POINT \(the one for this role's track\)/.test(draftSys) && /^PROOF POINT: /m.test((((allOut('Build Draft Prompt')[0] || {}).llm_body || {}).messages || [{}, {}])[1].content || '') && /straight apostrophes/.test(draftSys),
  'draft prompt: concrete posting detail (not the mission), the role\'s own proof point (B2), plain characters');
if (mode === 'live') {
  const f = reach('Falcon Analytics');
  ok(f.Channel === 'Email' && /Verified/.test(f['Contact Check']) && /layla.haddad@/.test(by('Falcon Analytics')['Contact Email / LinkedIn']), 'verified email + contact check = Email channel; Pipeline shows the email and LinkedIn');
  ok(f.Phone === '+971 4 555 0101' && f['Phone Source'] === 'Hunter Email Finder', 'phone from Hunter Email Finder');
  ok(reach('Mirage Data').Phone === '+971 2 555 0199' && reach('Mirage Data')['Phone Source'] === 'Hunter enrichment (email)', 'phone from Hunter enrichment');
  const pg = reach('Page Co');
  ok(pg.Phone === '+971 4 555 0177' && pg['Phone Source'] === 'Hunter enrichment (LinkedIn profile)' && pg.Channel === 'LinkedIn', 'no email: enrichment by LinkedIn profile still finds a phone');
  const sd = reach('Sand Dunes Co');
  ok(/no Website Domain/.test(sd['Contact Check']) && sd.Channel === 'LinkedIn' && /unconfirmed/.test(sd['Phone Source']), 'no Website Domain: Hunter by LinkedIn handle; email and phone flagged unconfirmed');
  ok(/accept_all/.test(reach('Mirage Data')['Email Status']) && reach('Mirage Data').Channel === 'LinkedIn', 'catch-all email = LinkedIn only');
  ok(run.hunter_lookups === 8 && !holds.some(h => h.stage === 'email lookup'), `Hunter: ${run.hunter_lookups} lookups (Tier A contacts, cap 8 in the test), a 404 is not an error`);
  const oryx = reach('Oryx Data');
  ok(oryx.Name === 'Maha Ali' && oryx.Channel === 'Email' && oryx.Phone === '+974 4400 1234' && /^Hunter domain search \(hr\)/.test(oryx['Contact Source']) && oryx.Type === 'Recruiter',
    'Hunter fallback: no contact on Google -> Domain Search -> person checked on Google -> email + phone; recruiter template');
  ok((allOut('Use Hunter Contacts')[0] || {}).extra && allOut('Use Hunter Contacts')[0].extra.every(x => x.contact_name !== 'Nadia Rahman') && by('Oryx Data')['Contact Name'] === 'Maha Ali',
    'B1: a Hunter person Google shows outside the role\'s market (Nadia Rahman, Kuala Lumpur) is skipped; the next one (Doha) is used');
  ok(run.hunter_domain_searches === 1 && run.contacts_from_hunter_fallback === 1 && by('Oryx Data')['Contact Name'] === 'Maha Ali' && tc('Oryx Data')['Contact Found?'] === 'Yes', 'Hunter fallback counted; Pipeline and Target Companies show the contact');
  ok(outreach.length === 8 && run.outreach_rows === 8, `8 Outreach rows (${outreach.map(r => r.Name).join(', ')})`);
  ok(run.mode === 'live', 'live mode');
} else {
  ok(!runs['Find Email (Hunter)'] && !runs['Hunter Email Count'], 'dry run makes no Hunter calls (lookups or fallback)');
  ok(outreach.every(r => r.Channel === 'LinkedIn' && r.Phone === 'not checked'), 'dry run: LinkedIn only, no phone lookups');
  ok(/^No contact: /.test(by('Oryx Data').Notes) && by('Oryx Data')['Contact Name'] === '', 'no contact found: the role is in Pipeline with the reason in Notes');
  ok(outreach.length === 7, `7 Outreach rows (2 from the role-first path) (${outreach.map(r => r.Name).join(', ')})`);
  ok(run.mode === 'dry_run' && /dry/.test(run.run_id), 'dry run mode recorded');
}
// --- UK sponsor check (sponsor-v1)
{ const fp = JSON.stringify(allOut('Filter Postings'));
  const spSum = reason('(sponsor check)', 'sponsor');
  ok(/^Register of \d{4}-\d\d-\d\d \(downloaded, \d+ rows\)\. UK companies: \d+ Yes, \d+ No, \d+ Check\. To confirm \(register name\): Mersey Insights/.test(spSum) && run.sponsor_register > 40000,
    'sponsor check: register downloaded, one Holds line sums it up, its date in the Runs row');
  ok(/^UK: no sponsorship \("unable to offer visa sponsor/.test(reason('Kingsway Data', 'eligibility')), 'UK role whose posting says it cannot sponsor: held "UK: no sponsorship"');
  ok(fp.includes('Asks for the right to work in the UK: check you will have it by the start date.') && !holds.some(h => /kingswaydata\/jobs\/1202/.test(h.reason) && /sponsor|eligibility/.test(h.stage)),
    'UK role asking for the right to work: kept, with the right-to-work note');
  ok(/^UK: sponsor unclear, confirm \(2 register names/.test(reason('Mersey Insights', 'sponsor')) && tc('Mersey Insights')['Hires Expats / Sponsors?'] === 'Check' && /\[UK sponsor [\d-]+: confirm the register name\./.test(tc('Mersey Insights').Notes),
    'two possible register names: the role is held "sponsor unclear, confirm"; Target Companies says Check with both names in Notes');
  ok(/UK: not a licensed sponsor/.test(reason('Falcon Analytics', 'sponsor')) === false && /Skip: fit 59/.test(reason('Falcon Analytics', 'fit gate')), 'a licensed sponsor (Companies House active) with a UK role: scored as normal');
  ok(tc('Kingsway Data')['Hires Expats / Sponsors?'] === 'Yes' && /\[UK sponsor [\d-]+: Kingsway Data Limited \(your shortlist \(Tier A\)\)/.test(tc('Kingsway Data').Notes), 'Tier A shortlist name: Yes, legal name in Notes');
  ok(tc('Brent Sales Co')['Hires Expats / Sponsors?'] === 'No' && !holds.some(h => h.company === 'Brent Sales Co' && h.stage !== 'sponsor') && run.companies_in >= 1,
    'UK target not on the register: No, not researched');
  ok(/^UK sponsor licence lost: .*B-rated/.test(reason('Old Bank Co', 'sponsor')) && tc('Old Bank Co')['Hires Expats / Sponsors?'] === 'No' && /LICENCE LOST/.test(tc('Old Bank Co').Notes),
    'a target that was Yes is now B-rated: licence lost flagged in Holds and Notes, set to No');
  ok(/^Discovery: not a UK licensed sponsor \(not on the register; Companies House: SOHO LABS LIMITED, none of them on the register\)/.test(reason('Soho Labs', 'intake')) && !added.some(r => r.Company === 'Soho Labs'), 'discovery: a UK company not on the register is not added (Holds row)');
  ok((allOut('CH Pick').find(x => x.q === 'Thames Metrics Ltd') || {}).number === '00000011', 'Companies House: the company with the register name in full is chosen ("Thames Metrics Ltd", not "Thames Metrics UK Limited")');
  const strand = added.find(r => r.Company === 'Strand Analytics') || {};
  ok(strand['Hires Expats / Sponsors?'] === 'Yes' && /Strand Analytics Ltd \(Companies House STRAND ANALYTICS LTD, 00000012\): Skilled Worker, A-rated; Companies House active \(00000012\)/.test(strand.Notes), 'discovery: a new UK company is looked up on Companies House first; its legal name is the register name: added with Yes');
  ok(allOut('Save Sponsor File').map(x => x.path || '').filter(Boolean).length === 4 || (runs['Save Sponsor File'] || []).length > 0, 'register copy, its date, the check summary and the Companies House cache saved');
}
// ---- Batch C (score-v21): job sources (alert emails, Apify, JSearch, LinkedIn search) ----
if (mode !== 'empty') {
  const sd = (out('Sources Done')[0] || {});
  const disc = sd.discovered || [];
  ok(run.src_li_alert >= 2 && run.src_indeed_alert === 1 && run.src_gulftalent_alert === 1 && run.src_apify_li >= 1 && run.src_apify_indeed === 1 && run.src_jsearch === 1 && run.src_li_search === 1,
    `sources: each found its roles (Runs: LinkedIn alerts ${run.src_li_alert}, Indeed ${run.src_indeed_alert}, GulfTalent ${run.src_gulftalent_alert}, Apify LinkedIn ${run.src_apify_li}, Apify Indeed ${run.src_apify_indeed}, JSearch ${run.src_jsearch}, LinkedIn search ${run.src_li_search})`);
  const sand = disc.find(d => d.company === 'Sandstone Labs') || {};
  ok(disc.filter(d => d.company === 'Sandstone Labs').length === 1 && /LinkedIn alert/.test(sand.found_by) && /Apify LinkedIn/.test(sand.found_by) && /Apify Indeed/.test(sand.found_by)
    && /indeed\.com\/viewjob/.test(sand.link) && /linkedin\.com\/jobs\/view\/4100000001/.test(sand.li_link) && (sand.poster || {}).handle === 'rana-aziz-sl',
    'one role from three sources is one posting: job site link kept, LinkedIn link and poster with it');
  ok(!disc.some(d => /Head of Revenue/.test(d.title) || d.company === 'Food Co') && !disc.some(d => d.company === 'Recent Co'), 'sources: a head-of title and an off-track card dropped; a role already in Pipeline not passed on');
  const ex = out('Expired Updates');
  ok(ex.some(x => x.id == 5 && x.address === 'Y2' && /4100000009/.test(x.values[0][0])), 'an existing Pipeline row (ID 5) gets its LinkedIn URL cell only, where the sources found its LinkedIn posting');
  const falcon = pipe.find(r => r.Company === 'Falcon Analytics' && r.Role === 'Data Analyst') || {};
  ok(falcon['LinkedIn URL'] === 'https://www.linkedin.com/jobs/view/4100000002/' && /falcon-analytics\.example\/jobs\/101/.test(falcon['Job Link']) && /LinkedIn alert/.test(falcon['Found By']),
    'a role on the company board and on LinkedIn: the board link stays the Job Link, the LinkedIn link goes in LinkedIn URL, Found By says LinkedIn alert');
  ok(pipe.every(r => r['LinkedIn Job Link'] === schema.pipeline.calculated['LinkedIn Job Link'] && r['Found By']), 'every Pipeline row: LinkedIn Job Link is the one formula over LinkedIn URL; Found By filled');
  const sh = holds.find(h => h.company === '(sources)' && /^Sources: /.test(h.reason)) || {};
  ok((sh.reason || '').includes(`Apify this month about $${(sd.apify_month || 0).toFixed(2)} of $4.5`) && run.apify_usd_month >= sd.apify_month && /JSearch 50 of 190/.test(sh.reason || '') && /stopped/.test(sh.reason || '') && /Blocked \(not retried\): pk\.indeed\.com/.test(sh.reason || ''),
    'one (sources) Holds line: counts, Apify month, JSearch month (from RapidAPI), LinkedIn stopped at the sign-in wall, Indeed blocked');
  ok(run.jsearch_month === 50 && run.apify_usd_month !== '' && run.li_pages >= 2, 'Runs row: JSearch and Apify month, LinkedIn page loads');
  const st = JSON.parse(fs.readFileSync(os.homedir() + '/.n8n-files/job-agent-test/sources_state.json', 'utf8'));
  ok(st.li && /sign-in/.test(st.li.stopped) && st.jsearch.count === 50 && (mode === 'live' ? Object.keys(st.emails || {}).length === 3 : !Object.keys(st.emails || {}).length),
    mode === 'live' ? 'sources_state.json saved: LinkedIn stopped for the day, JSearch count, the 3 emails used' : 'dry run: counters saved, emails not marked as used');
  const lot = (out('Add to Pipeline').find(r => r.Company === 'Lotus Trading') || null);
  ok(!lot || /Details from alert email/.test(lot.Notes), 'a role only the alert email describes says so in Notes');
}
// ---- score-v22: role-first path for source roles ----
if (mode !== 'empty') {
  const rfi = ((out('Role Details Done')[0] || {})._intake) || {};
  const rf = rfi.stats && rfi.stats.role_first || {};
  ok(rf.chosen === 4 && rf.waiting === 1 && rf.no_text === 1 && /Role-first: 5 roles from the job sources/.test(JSON.stringify(holds))
    && !holds.some(h => h.company === 'Lotus Trading' && h.stage === 'not scored') && !pipe.some(r => r.Company === 'Lotus Trading')
    && (mode !== 'live' || out('Holds Updates').some(u => u.address === 'A5:H5' && /no job description yet.*waiting since \d{4}-\d{2}-\d{2}/.test(u.values[0][4]))),
    `role-first: ${rf.chosen} source roles chosen for scoring (max 15); Lotus (only its alert card, page blocked, no LinkedIn link) waits as "no job description yet", not scored`);
  // 20 Nov 2026: Graph answers 429 twice to the Holds write (mock); the paced retry gets it through, and nothing is left to report
  if (mode === 'live') ok(out('Update Holds').length === 1 && !out('Update Holds').some(j => j.error) && !out('Holds Update Fails').length,
    'Update Holds: one write per row; a 429 storm (two refusals) is retried and the row written, no "(holds update)" failure row');
  ok(rfi.role_details && rfi.role_details.asked === 1 && rfi.role_details.full_after === 4 && /Descriptions: 4 of 4 roles chosen for scoring/.test(JSON.stringify(holds)),
    'details actor only for the chosen role with no description (1 asked); all 4 chosen end with full text');
  const rfAdded = added.filter(r => /^Added by the agent from job sources on /.test(r.Notes));
  ok(rfAdded.length === 3 && rfAdded.every(r => r.Status === 'Researched') && rfAdded.some(r => r.Company === 'Gulf Bright Trading'),
    'role-first companies added to Target Companies as Researched, "Added by the agent from job sources" (Gulf Bright Trading named right from its alert email)');
  ok(by('Sandstone Labs')['Contact Name'] === 'Rana Aziz' && by('Juniper Retail')['Contact Name'] === 'Zaid Noor' && by('Gulf Bright Trading').Tier === 'B' && !by('Gulf Bright Trading')['Contact Name'],
    'role-first contacts: the job poster (Sandstone); one search picked by code for a Tier A role with no poster (Juniper: not the former employee, not the one in London); Tier B none (Gulf Bright)');
  const rfq = allOut('RF Contact Search Build');
  ok(rfq.length === 1 && (runs['Serper RF Contact Search'] || []).length === 1 && /"Juniper Retail"/.test(rfq[0].rf_search.q) && !rfq.some(x => x.company === 'Gulf Bright Trading'),
    'one role-first contact search this run (cap 10), none for Tier B');
  ok(!(runs['Fetch Board'] || []).some(r => /Sandstone|Juniper|Gulf Bright/.test(JSON.stringify(r))) && !allOut('Build Job Requests').some(x => x.role_first && x.site),
    'role-first companies skip board and Google job searches');
}
// ---- score-v25: Groq tokens in the Runs row (from each reply's usage) ----
if (mode !== 'empty') ok(run.groq_tokens > 1000 && run.groq_tokens_day >= run.groq_tokens && run.groq_limited === 0 && !holds.some(h => h.Company === '(model limit)'),
  `Runs: Groq tokens this run (${run.groq_tokens}) and today (${run.groq_tokens_day}), no role left at the model limit`);
// ---- score-v23: the weekly Holds archive (every day in the test): Kestrel Pay's 60-day-old hold (row 4) is saved, then deleted ----
{
  const ha = out('Holds Archive')[0];
  if (mode === 'live') {
    const st = n => Date.parse((runs[n] || [{}])[0].startTime || 0) || Number((runs[n] || [{}])[0].startTime || 0);
    const file = ha && ha.path && fs.existsSync(ha.path) ? fs.readFileSync(ha.path, 'utf8') : '';
    const del = out('Delete Old Holds'), row = out('Add Archive Hold')[0] || {};
    ok(ha && ha.rows === 1 && /Kestrel Pay/.test(file) && !/Quiet Co|Lotus Trading/.test(file) && del.length === 1
      && JSON.stringify(allOut('Holds Archive Deletes')) === JSON.stringify([{ sheet: 'Holds', address: 'A4:H4' }])
      && st('Update Holds') <= st('Delete Old Holds') && /Moved 1 Holds rows .* 1 of 1 blocks removed/.test(row.Reason || '') && row.Company === '(holds archive)',
      'weekly Holds archive: the one row older than 14 days (not the auto-fill row) saved to a CSV, then deleted (A4:H4), after the in-place updates, with a summary Holds row');
  } else ok(!ha, 'Holds archive only on live runs');
}
console.log(`\n${pipe.length} Pipeline rows, ${outreach.length} Outreach rows, ${upd.length} Target Companies updates, ${added.length} added, ${holds.length} holds. Run row:\n` + JSON.stringify(run));
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
