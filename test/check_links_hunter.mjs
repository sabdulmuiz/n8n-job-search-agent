// Checks links (plain URLs, old =HYPERLINK cells read back as URLs) and Hunter credit pacing.
// Usage: node test/check_links_hunter.mjs
import fs from 'node:fs';
const helpers = fs.readFileSync(new URL('../src/nodes/_helpers.js', import.meta.url), 'utf8');
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
const run = (nodes, body) => new Function('$', helpers + '\n' + body)(n => { if (!(n in nodes)) throw new Error('no node ' + n); return items(nodes[n]); });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const cfg = { Config: [{}] };
// links: plain URLs (a formula in an empty table column is copied by Excel into every row, 7 Nov 2026)
const outNode = (f, B) => new Function('$', fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8').replace('//@helpers', helpers))(n => ({ first: () => ({ json: n === 'Config' ? cfg.Config[0] : n === 'Build Run Output' ? B : {} }), all: () => [] }));
const B = { write: true, pipeline_rows: [{ 'Job Link': 'https://a.example/jobs/1', 'Apply Link': '=HYPERLINK("https://a.example/apply/1","https://a.example/apply/1")' }],
  outreach_rows: [{ Name: 'B', 'LinkedIn Profile': 'https://www.linkedin.com/in/demo-b' }] };
const pOut = outNode('out_pipeline.js', B)[0].json, oOut = outNode('out_outreach.js', B)[0].json;
ok(pOut['Job Link'] === 'https://a.example/jobs/1' && pOut['Apply Link'] === 'https://a.example/apply/1' && oOut['LinkedIn Profile'] === 'https://www.linkedin.com/in/demo-b',
  'Job Link, Apply Link and LinkedIn Profile are written as plain URLs, never as formulas');
ok(!Object.values(pOut).concat(Object.values(oOut)).some(v => /^=HYPERLINK/i.test(String(v))), 'no =HYPERLINK in the rows written (an old one is turned back into its URL)');
ok(run(cfg, `return cellOf({ 'Job Link': '=HYPERLINK("https://a.example/1","https://a.example/1")' }, 'Job Link')`) === 'https://a.example/1'
  && run(cfg, `return cellOf({ 'Job Link': 'https://a.example/1' }, 'Job Link')`) === 'https://a.example/1',
  'dedupe reads the same URL from an old =HYPERLINK cell and a new plain one');
// Hunter credit pacing
const acctNodes = r => ({ Config: [{ today: '2026-11-06' }], 'Hunter Account': [r] });
const acct = r => run(acctNodes(r), 'return hunterAccount()');
const a1 = acct({ data: { reset_date: '2026-11-18', requests: { credits: { used: 23.4, available: 50, remaining: 26.6 } } } });
ok(a1 && a1.left === 26.6 && a1.days === 12 && a1.budget === 2, 'Hunter budget: 26.6 credits left, 12 days to reset = 2 a day');
ok(acct({ error: { message: 'Unauthorized' } }) === null, 'Hunter account call failed: no budget, the caps apply');
ok(run(cfg, 'return [hunterLookupCap(null, 2, 0), hunterLookupCap({ budget: 5 }, 2, 0), hunterLookupCap({ budget: 1 }, 2, 0), hunterLookupCap({ budget: 3 }, 2, 2), hunterLookupCap({ budget: 0 }, 2, 0)].join()') === '2,2,1,1,0',
  'lookups per run: the lower of the cap and the budget left after the Domain Search fallback');

// Tier A lookups first; the backup company-wide search only on what they leave (at least 2 credits)
const H2 = { daily_cap: 1, limit: 2 };
ok(run(cfg, `return [hunterBackupPlan(null, 2, ${JSON.stringify(H2)}).searches, hunterBackupPlan({ budget: 2 }, 2, ${JSON.stringify(H2)}).searches, hunterBackupPlan({ budget: 3 }, 2, ${JSON.stringify(H2)}).searches, hunterBackupPlan({ budget: 4 }, 2, ${JSON.stringify(H2)}).searches, hunterBackupPlan({ budget: 2 }, 0, ${JSON.stringify(H2)}).searches].join()`) === '1,0,0,1,1',
  'backup search: runs only with at least 2 credits left after the Tier A lookups (caps apply without the account call)');
const pickSrc = fs.readFileSync(new URL('../src/nodes/hunter_pick.js', import.meta.url), 'utf8').replace('//@helpers', '');
const pickCfg = { today: '2026-11-06', run_id: 'T', dry_run: false, draft_tiers: ['A'], caps: { hunter_daily_cap: 2, hunter_tiers: ['A'] }, hunter_domain_search: { enabled: true, daily_cap: 1, limit: 2 } };
const cand = (n, extra) => ({ tier: 'A', company: 'Co' + n, contact_name: 'P' + n, linkedin_url: 'https://www.linkedin.com/in/p' + n, market_rank: 0, age_days: 1, fit_score: 80, job_id: 'j' + n, ...extra });
const needRole = { tier: 'A', company: 'NoContact Ltd', role: 'Analyst', domain: 'nocontact.example', job_link: 'https://jobs.example/1', track: 'BA', market_rank: 0, age_days: 1, fit_score: 85 };
const pick = (left, cands, outreach) => run({ Config: [pickCfg], 'Hunter Account': [{ data: { reset_date: '2026-11-18', requests: { credits: { remaining: left } } } }],
  'Collect Company Results': [{ results: [{ candidates: cands, contact_needed: [needRole] }] }], 'Read Suppression': [], 'Read Outreach': outreach || [] }, pickSrc);
const p1 = pick(48, [cand(1), cand(2)]);   // budget 4, 2 lookups first, 2 left: search runs
ok(p1.length === 1 && p1[0].json.job && p1[0].json.query === 'domain=nocontact.example', 'budget 4, 2 Tier A lookups: the backup search runs on the 2 credits left');
const p2 = pick(36, [cand(1), cand(2)]);   // budget 3, 2 lookups first, 1 left: skipped with a Holds row
ok(p2.length === 1 && p2[0].json.skip && p2[0].json.holds.length === 1 && p2[0].json.holds[0].company === 'NoContact Ltd' && /2 went to Tier A contact lookups first/.test(p2[0].json.holds[0].reason),
  'budget 3, 2 Tier A lookups: backup search skipped, with a Holds reason');
const p3 = pick(36, [cand(1), cand(2)], [{ Name: 'P2', Company: 'Co2', 'LinkedIn Profile': 'https://www.linkedin.com/in/p2' }]);
ok(p3.length === 1 && p3[0].json.job, 'a contact already in Outreach gets no lookup, so the backup search can use that credit');
const p4 = pick(24, [cand(1), cand(1, { job_id: 'j9' })]);   // budget 2, one person (2 roles) = 1 lookup, 1 left
ok(p4[0].json.skip && p4[0].json.lookups_first === 1, 'one lookup per person, best role first; budget 2 leaves 1, so the search is skipped');
// 18 Nov 2026: a Hunter Email Finder 404 / "not found" is its normal "no email found" answer: no Holds row; other errors still get one
{
  const mc = fs.readFileSync(new URL('../src/nodes/merge_contact.js', import.meta.url), 'utf8').replace('//@helpers', helpers);
  const mcCfg = { today: '2026-11-18', markets: { UAE: { aliases: ['uae', 'dubai'], gl: 'ae' } }, contact_check_pass: ['Verified', 'Likely'] };
  const lp = { company: 'Fable Co', role: 'Analyst', domain: 'fable.example', job_link: 'https://jobs.example/1', contact_market: 'UAE', contact_role: 'Sales Manager',
    linkedin_url: 'https://www.linkedin.com/in/demo-p' };
  const runMc = finder => new Function('$', '$input', mc)(n => items(n === 'Config' ? [mcCfg] : n === 'Loop Contacts' ? [lp] : n === 'Find Email (Hunter)' ? [finder] : [{}]),
    items([{ _enrich_skipped: true }]))[0].json;
  const r404 = runMc({ error: { message: '404 - "{\\"errors\\":[{\\"id\\":\\"not_found\\"}]}"', httpCode: '404' } });
  const r500 = runMc({ error: { message: '500 - Internal error' } });
  const hs = r => (r.pre_holds || []).filter(h => h.stage === 'email lookup');
  ok(hs(r404).length === 0 && r404.contact_check === 'No email found' && !r404.email, 'Hunter 404: "No email found", no Holds row');
  ok(hs(r500).length === 1 && /Email Finder error/.test(hs(r500)[0].reason), 'another Hunter error still gets its Holds row');
  ok(r404.email_status === 'not found' && r500.email_status === 'lookup error', 'Hunter 404: Email Status "not found" (so Outreach Notes say "LinkedIn only (not found)"); other errors "lookup error" (19 Nov 2026)');
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
