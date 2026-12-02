// Makes test/build/test_<mode>.json from workflow/job_search_agent.json:
// Excel reads -> fixture Code nodes (rows shaped like the Excel tables, dates as Excel day numbers),
// Excel writes -> pass-through Code nodes, endpoints -> the local mock server, credentials removed.
// Usage: node test/make_test_workflow.mjs [live|dry|empty]
import fs from 'node:fs';
import os from 'node:os';
const mode = process.argv[2] || 'live';
const wf = JSON.parse(fs.readFileSync(new URL('../workflow/job_search_agent.json', import.meta.url)));
const schema = JSON.parse(fs.readFileSync(new URL('../sample-data/workbook_schema.json', import.meta.url)));
const M = 'http://127.0.0.1:8787';
const serial = d => Math.round((Date.UTC(...new Date(Date.now() - d * 86400000).toISOString().slice(0, 10).split('-').map((x, i) => i === 1 ? x - 1 : +x)) - Date.UTC(1899, 11, 30)) / 86400000);
// every table column present, like the Excel node's Get Rows output ('' for an empty cell)
const full = (key, rows) => rows.map(r => Object.fromEntries([...schema[key].columns, ...schema[key].agent_columns].map(c => [c, r[c] !== undefined ? r[c] : ''])));
const TC = (Company, Market, Status, more = {}) => ({ Company, Market, Status, 'Track Fit': 'BA', 'Contact Found?': 'No', 'Hires Expats / Sponsors?': 'Verify', ...more });
// UK sponsor check: a fresh folder for the register copy and caches, with a fictional shortlist (one Tier A name)
const SPONSOR_DIR = os.homedir() + '/.n8n-files/job-agent-test';
fs.rmSync(SPONSOR_DIR, { recursive: true, force: true });
fs.mkdirSync(SPONSOR_DIR, { recursive: true });
fs.writeFileSync(SPONSOR_DIR + '/sponsor_shortlist.json', JSON.stringify({ source: 'test shortlist', tier_a: ['Kingsway Data Limited'],
  step4: { 'Kingsway Data Limited': ['Pass', 'Active', '00000001'], 'Mersey Insights Ltd': ['Pass', 'Active', '00000002'] } }));
// 27 Nov 2026: a saved pick_texts.json (one unrelated entry), so the picks know which rows have text
fs.writeFileSync(SPONSOR_DIR + '/pick_texts.json', JSON.stringify({ 'id:999': { jd: 'x'.repeat(800), date: '2026-11-01', company: 'Elsewhere', role: 'Analyst' } }));
const fixtures = {
  'Read Target Companies': full('targets', [
    TC('Falcon Analytics', 'UAE', 'To research', { 'Careers Page': 'https://boards.greenhouse.io/falconanalytics', 'Website Domain': 'falcon-analytics.example' }),
    TC('Falcon Analytics LLC', 'UAE', 'To research', { 'Website Domain': 'falcon-analytics.example', 'Job Link': 'https://job-boards.greenhouse.io/falconanalytics/jobs/105' }),
    TC('Dune Ledger', 'Saudi Arabia', 'Researched', { 'Track Fit': 'GTM', 'Careers Page': 'https://jobs.lever.co/duneledger', 'Website Domain': 'dune-ledger.example', 'Last Researched': serial(20) }),
    TC('Oasis Ops', 'Remote', 'To research', { 'Track Fit': 'STRAT', 'Careers Page': 'https://jobs.ashbyhq.com/oasisops', 'Website Domain': 'oasis-ops.example', Startup: 'Y' }),
    TC('Thames Metrics', 'UK', 'To research', { 'Careers Page': 'https://thames-metrics.example/careers' }),
    TC('Cove Co', 'Qatar', 'To research', {}),   // empty Domain and Careers Page; auto-fill finds nothing
    TC('Quiet Co', 'Qatar', 'Contacted', { 'Website Domain': 'quietco.example', 'Job Link': 'https://quiet.example/jobs/201', 'Last Researched': serial(20) }),
    TC('Muted Corp', 'UAE', 'To research', { 'Website Domain': 'muted.example' }),
    TC('Recent Co', 'UAE', 'Researched', { 'Website Domain': 'recent.example', 'Job Link': 'https://job-boards.greenhouse.io/recentco/jobs/701', 'Last Researched': serial(3) }),
    TC('Low Fit', 'Netherlands', 'To research', { 'Track Fit': 'GTM', 'Careers Page': 'https://jobs.lever.co/lowfit', 'Website Domain': 'lowfit.example', 'Job Link': 'http://127.0.0.1:8787/indeed/viewjob?jk=abc12345' }),
    TC('Mirage Data', 'UAE', 'Applied', { 'Careers Page': 'https://boards.greenhouse.io/mirage', 'Website Domain': 'mirage-data.example' }),
    TC('Number Co', 'Remote', 'To research', { 'Website Domain': 'number-co.example' }),
    TC('Deferred Co', 'Pakistan', 'Researched', { 'Website Domain': 'deferred.example', 'Last Researched': serial(16) }),   // 2 Dec 2026 (E): the newest overdue recheck waits
    TC('Sand Dunes Co', 'Saudi Arabia', 'To research', { 'Track Fit': 'GTM', 'Careers Page': 'https://www.linkedin.com/company/sand-dunes-co/jobs/', 'Job Link': 'https://www.linkedin.com/jobs/view/4012345678/', "Contact's LinkedIn": 'https://www.linkedin.com/in/rania-hiring/' }),
    TC('Page Co', 'UAE', 'To research', { 'Website Domain': 'page-co.example', 'Job Link': 'http://127.0.0.1:8787/careers/bi-analyst' }),
    TC('Oryx Data', 'Qatar', 'Researched', { 'Careers Page': 'https://careers.smartrecruiters.com/OryxData', 'Website Domain': 'oryx.example', 'Last Researched': serial(15) }),
    TC('Parked Co', 'UAE', 'Parked', { 'Website Domain': 'parked.example' }),
    TC('Fresh Co', 'UAE', 'Researched', { 'Website Domain': 'fresh.example', 'Careers Page': 'https://boards.greenhouse.io/freshco', 'Last Researched': serial(2) }),   // board check: a new role
    // score-v20: careers sites. Harbour Data's Workday site has a new matching role (board check, then research in full);
    // Gate Co's iCIMS site shows a bot check, so its row becomes "Google only"
    TC('Harbour Data', 'UAE', 'Researched', { 'Track Fit': 'GTM', 'Website Domain': 'harbour-data.example', 'Careers Platform': 'Workday', 'Careers Board': 'harbour.wd5/Harbour_Careers', 'Last Researched': serial(2) }),
    TC('Gate Co', 'UAE', 'Researched', { 'Website Domain': 'gate-co.example', 'Careers Platform': 'iCIMS', 'Careers Board': 'careers-gateco.icims.com', 'Last Researched': serial(2) }),
    TC('Turned Down Co', 'UAE', 'Applied', { 'Website Domain': 'turned-down.example', 'Job Link': 'https://turned-down.example/jobs/9' }),
    TC('Desert Fintech', 'UAE', 'To research', { 'Website Domain': 'desert-fintech.example', 'Careers Page': 'https://www.linkedin.com/company/desert-fintech/jobs/', 'Job Link': 'https://ae.linkedin.com/jobs/view/business-analyst-at-desert-fintech-4099990001' }),   // read logged out
    TC('Kestrel Pay', 'Saudi Arabia', 'To research', { 'Careers Page': 'https://kestrelpay.pinpointhq.com', 'Website Domain': 'kestrel-pay.example' }),
    // UK sponsor check (sponsor-v1): Kingsway Data is a Tier A shortlist name; Mersey Insights has two register names (Check);
    // Brent Sales Co is not on the register (not researched); Old Bank Co was Yes and is now B-rated (licence lost)
    TC('Kingsway Data', 'UK', 'To research', { 'Careers Page': 'https://boards.greenhouse.io/kingswaydata', 'Website Domain': 'kingsway.example' }),
    TC('Mersey Insights', 'UK', 'To research', { 'Careers Page': 'https://boards.greenhouse.io/merseyinsights', 'Website Domain': 'mersey.example' }),
    TC('Brent Sales Co', 'UK', 'To research', { 'Website Domain': 'brent.example' }),
    TC('Old Bank Co', 'UK', 'Researched', { 'Website Domain': 'oldbank.example', 'Hires Expats / Sponsors?': 'Yes', 'Last Researched': serial(3) })
  ]),
  'Read Pipeline': full('pipeline', [
    // score-v30 open check: a pick candidate LinkedIn shows as closed, one whose company page says it is filled, and an Applied row whose LinkedIn posting closed
    // 27 Nov 2026 (fix items 4, 8): a pick candidate whose text was never saved and whose only link is LinkedIn: not re-scored, not marked
    { ID: 1, 'Date Added': serial(1), Company: 'Textless Co', Role: 'Business Analyst', Track: 'BA', Market: 'UAE', Tier: 'A', 'Fit Score': 95, 'Job Link': 'https://www.linkedin.com/jobs/view/4100000097/', Status: 'Shortlisted' },
    { ID: 2, 'Date Added': serial(2), Company: 'Shut Co', Role: 'Revenue Operations Analyst', Track: 'GTM', Market: 'UAE', Tier: 'A', 'Fit Score': 91, 'Job Link': 'https://www.linkedin.com/jobs/view/4100000099/', 'LinkedIn URL': 'https://www.linkedin.com/jobs/view/4100000099/', Status: 'Shortlisted', 'Next Action': 'APPLY TODAY (1): Apply with a tailored CV' },
    { ID: 3, 'Date Added': serial(2), Company: 'Filled Co', Role: 'Business Analyst', Track: 'BA', Market: 'UAE', Tier: 'A', 'Fit Score': 88, 'Job Link': 'https://filled.example/jobs/3', Status: 'Shortlisted', Notes: 'old note' },
    { ID: 4, 'Date Added': serial(6), Company: 'Sent Co', Role: 'Data Analyst', Track: 'BA', Market: 'UAE', Tier: 'A', 'Fit Score': 86, 'Job Link': 'https://www.linkedin.com/jobs/view/4100000098/', Status: 'Applied', 'Applied Date': serial(3) },
    { ID: 5, 'Date Added': serial(3), Company: 'Recent Co', Role: 'Data Analyst', 'Job Link': 'https://recent.example/jobs/650', Status: 'Shortlisted', 'Run ID': 'old-run', 'Job ID': 'greenhouse:recentco:650' },
    { ID: 6, 'Date Added': serial(20), Company: 'Quiet Co', Role: 'Office Analyst', 'Job Link': 'https://quiet.example/jobs/201', Status: 'Ghosted' },
    { ID: 7, 'Date Added': serial(10), Company: 'Turned Down Co', Role: 'Business Analyst', 'Job Link': 'https://turned-down.example/jobs/1', Status: 'Rejected', 'Applied Date': serial(9) }
  ]),
  'Read Outreach': full('outreach', [
    // C1: sent 8 days ago, not finished, no Pipeline row: gets a follow-up draft. Sent 9 days ago to a closed role (ID 6,
    // Ghosted): finished, no follow-up. Sent 8 days ago, but Replied? Yes: finished.
    { Name: 'Dana Reed', Company: 'Old Bank Co', 'Their Role': 'Analytics Manager', Type: 'Hiring manager', Channel: 'LinkedIn', 'Date Sent': serial(8), 'LinkedIn Profile': 'https://www.linkedin.com/in/dana-reed-ob' },
    { Name: 'Sami Noor', Company: 'Quiet Co', 'Their Role': 'Office Manager', Type: 'Hiring manager', Channel: 'LinkedIn', 'Date Sent': serial(9), 'Linked Pipeline ID': 6, 'LinkedIn Profile': 'https://www.linkedin.com/in/sami-noor-qc' },
    { Name: 'Lena Ross', Company: 'Old Bank Co', 'Their Role': 'Head of Risk', Type: 'Hiring manager', Channel: 'LinkedIn', 'Date Sent': serial(8), 'Replied?': 'Yes', 'LinkedIn Profile': 'https://www.linkedin.com/in/lena-ross-ob' },
    // score-v16: "Don't send" in Notes (the contact left) is finished too
    { Name: 'Omar Said', Company: 'Old Bank Co', 'Their Role': 'Sales Lead', Type: 'Hiring team', Channel: 'LinkedIn', 'Date Sent': serial(8), Notes: "Don't send: the contact has left Old Bank Co.", 'LinkedIn Profile': 'https://www.linkedin.com/in/omar-said-ob' },
    { Name: 'Hana Yusuf', Company: 'Recent Co', 'Their Role': 'Talent Partner', Type: 'Recruiter', Channel: 'LinkedIn', 'Date Sent': serial(2), 'Linked Pipeline ID': 5,
      'LinkedIn Profile': 'https://www.linkedin.com/in/hana-yusuf', 'LinkedIn Note (draft)': 'Hi Hana, your role caught my eye. I bring 3 years of B2B sales and SQL/Power BI work. Would you be open to a 10-minute call this week?' }
  ]),
  'Read Holds': full('holds', [ { Date: serial(1), Company: '(batch)', Stage: 'intake', Reason: 'old' },
    { Date: serial(30), Company: 'Quiet Co', Stage: 'auto-fill', Reason: 'Not filled: Careers Page (the search found nothing).' },
    { Date: serial(60), Company: 'Kestrel Pay', Role: 'Data Analyst', Stage: 'fit gate', Reason: 'Skip: fit 40 < 60.', 'Job Link': 'https://kestrelpay.pinpointhq.com/en/postings/cccccccc-3333-4333-8333-000000000003' },
    // score-v23: Lotus's role was already listed as waiting: its row is updated in place, not added again
    { Date: serial(2), Company: 'Lotus Trading', Role: 'Business Analyst', Stage: 'not scored', Reason: 'Not scored today: no job description yet.', 'Job Link': 'https://pk.indeed.com/viewjob?jk=aa11bb22cc33dd44' } ]),
  'Read Suppression': full('suppression', [ { Type: 'domain', Value: 'muted.example', Reason: 'rejected me', Added: serial(20) } ])
};
if (mode === 'empty') fixtures['Read Target Companies'] = full('targets', [TC('Recent Co', 'UAE', 'Researched', { 'Website Domain': 'recent.example', 'Last Researched': serial(3) })]);   // researched 3 days ago, no new link
for (const n of wf.nodes) {
  // 27 Nov 2026: Read Runs is a code node over a Graph read now; the test gives it the fixture rows directly
  if (n.name === 'Read Runs') { n.parameters = { jsCode: `return ${JSON.stringify(fixtures['Read Runs'] || [])}.map(r => ({ json: r }));` }; }
  if (n.type === 'n8n-nodes-base.microsoftExcel') {
    const read = n.parameters.operation === 'getRows' || n.parameters.operation === 'readRows';
    n.type = 'n8n-nodes-base.code'; n.typeVersion = 2;
    n.parameters = { jsCode: read ? `return ${JSON.stringify(fixtures[n.name] || [])}.map(r => ({ json: r }));` : 'return $input.all();' };
    delete n.credentials;
  }
  if (n.type === 'n8n-nodes-base.httpRequest') { delete n.parameters.authentication; delete n.parameters.genericAuthType; delete n.parameters.nodeCredentialType; delete n.credentials; }
  if (n.name === 'Config') {
    let s = n.parameters.jsCode;
    s = s.replace(/greenhouse: '[^']+'/, `greenhouse: '${M}/gh'`).replace(/lever: '[^']+'/, `lever: '${M}/lever'`)
      .replace(/ashby: '[^']+'/, `ashby: '${M}/ashby'`).replace(/workable: '[^']+'/, `workable: '${M}/workable'`).replace(/smartrecruiters: '[^']+'/, `smartrecruiters: '${M}/sr'`).replace(/linkedin_jobs: '[^']+'/, `linkedin_jobs: '${M}/li'`).replace(/pinpoint: '[^']+'/, `pinpoint: '${M}/pinpoint/{slug}'`)
      .replace(/n8n_api: '[^']+'/, `n8n_api: '${M}/n8napi'`).replace(/graph: '[^']+'/, `graph: '${M}/graph'`).replace(/serper: '[^']+'/, `serper: '${M}/serper'`).replace(/hunter: '[^']+'/, `hunter: '${M}/hunter'`)
      .replace(/base_url: '[^']+'/g, `base_url: '${M}/llm'`).replace('daily_company_cap: 20,', 'daily_company_cap: ' + (process.env.E2E_CAP || 23) + ',').replace('hunter_daily_cap: 2', 'hunter_daily_cap: 8')
      .replace('pause_seconds: 8', 'pause_seconds: 1').replace('trust_first_seen_dates: false', 'trust_first_seen_dates: true')   // the Kestrel Pay (Pinpoint) fixtures test other rules; the date-unknown hold has its own unit test
      .replace('max_companies_per_run: 3', 'max_companies_per_run: 4').replace('tpm: 8000', 'tpm: 0').replace('retry_waits: [15, 30, 60]', 'retry_waits: [0, 0, 0]').replace('manual_runs_live: false', `manual_runs_live: ${mode === 'live'}`)
      .replace('dream_targets: [],', "dream_targets: ['Kestrel Pay'],")
      .replace('  topup: {\n    enabled: true,', `  topup: {\n    enabled: ${process.env.E2E_TOPUP === '1'},`)   // 2 Dec 2026: the fixtures count companies; the top-up has its own run (E2E_TOPUP=1) and unit check
      .replace("proxy: ''             // tests only", `proxy: '${M}/cs'             // tests only`).replace('pause_ms: 800,', 'pause_ms: 0,')
      .replace(/sponsor_register: '[^']+'/, `sponsor_register: '${M}/sponsor/page'`).replace(/companies_house: '[^']+'/, `companies_house: '${M}/ch'`).replace(/nl_register: '[^']+'/, `nl_register: '${M}/ind/register'`)
      .replace("files_dir: '',", `files_dir: '${SPONSOR_DIR}',`).replace('min_rows: 50000,', 'min_rows: 5,').replace('companies_house: { enabled: false', 'companies_house: { enabled: true')
      .replace('pace_ms: 600', 'pace_ms: 50')
      .replace('holds_archive: { enabled: true, weekly_day: 1,', 'holds_archive: { enabled: true, weekly_day: null,')
      .replace(/(\n    weekly_day: )1,/, '$1null,')   // discovery: every search on every test day (the daily/weekly split is checked in check_c2.mjs)   // the weekly archive runs on every test day
      // Batch C: the job sources answer from the mock; LinkedIn's pause is cut to a few milliseconds
      .replace(/apify: 'https:[^']+'/, `apify: '${M}/apify'`).replace(/jsearch: 'https:[^']+'/, `jsearch: '${M}/jsearch'`).replace(/linkedin_search: '[^']+'/, `linkedin_search: '${M}/lisearch'`)
      .replace('pause_s: [4, 11],', 'pause_s: [0, 0.02],').replace("excel_workbook_id: ''", "excel_workbook_id: 'TEST-WORKBOOK'").replace("test_workbook_id: ''", "test_workbook_id: 'TEST-COPY'");
    // Batch E5: the summary email on, to the mock mailbox's own address (the mock refuses any other recipient)
    s = s.replace("    enabled: false,               // on once Mail.Send is added", "    enabled: true,               // on once Mail.Send is added")
      .replace("    to: '',                       // your own address", "    to: 'me@mailbox.example',                       // your own address");
    if (mode === 'empty') s = s.replace('discovery: {\n    enabled: true', 'discovery: {\n    enabled: false').replace('sources: {\n    enabled: true', 'sources: {\n    enabled: false');
    n.parameters.jsCode = s;
  }
}
// `n8n execute` may start from the schedule trigger (n8n 2.x), which makes every run live.
// Dry and empty runs keep only the manual trigger, as when you click Execute workflow.
// The "Run agent now" link (a webhook) is tested on its own (test/check_run_guard.mjs), so it is removed here.
wf.nodes = wf.nodes.filter(n => !['Run Agent Link', 'Mode: Link'].includes(n.name) && (mode === 'live' || n.type !== 'n8n-nodes-base.scheduleTrigger'));
for (const k of Object.keys(wf.connections)) if (!wf.nodes.some(n => n.name === k)) delete wf.connections[k];
wf.id = 'jsatest' + mode;
wf.name = 'TEST ' + mode;
fs.mkdirSync(new URL('./build/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./build/test_${mode}.json`, import.meta.url), JSON.stringify(wf, null, 2));
console.log('wrote test/build/test_' + mode + '.json');
