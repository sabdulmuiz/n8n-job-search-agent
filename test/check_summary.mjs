// Checks the morning summary email (Batch E5, apply-v1), outside n8n, on made-up data: the hard check on the recipient
// (only your own address, one recipient, no Cc/Bcc/Reply-To, the signed-in mailbox), the content, the failure email,
// and that nothing is built while it is off or on a dry run.  Usage: node test/check_summary.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const NOW = Date.parse('2026-11-18T03:00:00Z');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const $now = { toFormat: () => '2026-11-18', toMillis: () => NOW, toISO: () => new Date(NOW).toISOString() };
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'production' }, $now, () => one({}), Date)[0].json;
C.started_ms = NOW; C.today = '2026-11-18'; C.dry_run = false; C.write_enabled = true; C.run_id = 'test';
const items = arr => ({ first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) });
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
const src = f => read(f).replace('//@helpers', read('_helpers.js')).replace('//@inbox', read('_inbox.js'));
const run = async (file, nodes, input, cfg, cfgName = 'Config') => (await new AsyncFn('$', '$input', src(file))(n => {
  if (n === cfgName) return items([cfg]); if (!(n in nodes)) throw new Error('node not run: ' + n); return items(nodes[n]); }, items(input))).map(i => i.json);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const ME = 'me@mailbox.example';
const on = { ...C, summary_email: { ...C.summary_email, enabled: true, to: ME } };
const XL = 46344;   // 2026-11-18
const B = { run_row: { run_id: 'r1', companies_in: 9, roles_scored: 12, holds: 30, runtime_sec: 900, groq_tokens_day: 150000, groq_limited: 0, serper_credits_left: 250, hunter_credits_left: 40, apify_usd_month: 1.2, sources_broken: '' },
  picks: [{ rank: 1, backup: false, provisional: true, posted_days_ago: 2, company: 'Harbor Analytics', role: 'RevOps Analyst', market: 'UAE', fit: 92, apply_link: 'https://harbor.example/jobs/8', linkedin_link: 'https://www.linkedin.com/jobs/view/1', pack: 'private/Applications/2026-11-18/HarborAnalytics_RevOpsAnalyst/',
    contact: { name: 'Lena Park', linkedin: 'https://www.linkedin.com/in/lena', note_ready: true } },
    { rank: 16, backup: true, provisional: false, company: 'Lantern <Labs>', role: 'Data Analyst', market: 'UK', fit: 86, job_link: 'https://lantern.example/jobs/10', pack: '' }],
  pipeline_rows: [{ Company: 'Harbor Analytics', Role: 'RevOps Analyst', Market: 'UAE', Tier: 'A', 'Fit Score': 92, 'Apply Link': 'https://harbor.example/jobs/8' }], outreach_rows: [{}], expired: [] };
const nodes = { 'Build Run Output': [B], 'Inbox Match': [{ summary: { write: false, matched: [{ type: 'rejection', company: 'Foodics' }], not_matched: [{}] } }],
  'Read Pipeline': [{ Company: 'Careem', Role: 'Analyst', 'Applied Date': XL - 1 }, { Company: 'Old', Role: 'X', 'Applied Date': XL - 3 }],
  'Read Outreach': [{ Name: 'Sami Noor', Company: 'Quiet Co', 'Reply Date': XL - 1 }] };

// ---- off, dry run ----
ok((await run('summary_build.js', nodes, [{}], C)).length === 0 && C.summary_email.enabled === false && C.summary_email.to === '', 'off by default, with no address in the repo: nothing is built');
ok((await run('summary_build.js', nodes, [{}], { ...on, dry_run: true })).length === 0, 'a dry run sends no summary');

// ---- content ----
const m = (await run('summary_build.js', nodes, [{}], on))[0];
const h = m.message.body.content;
ok(m.message.subject === 'Job agent, Wed 18 Nov: 1 roles ready to apply (target 15), 1 new role, 1 draft' && m.message.toRecipients.length === 1 && m.message.toRecipients[0].emailAddress.address === ME,
  'subject and the one recipient: ' + m.message.subject);
ok(/<a href="https:\/\/harbor\.example\/jobs\/8">job<\/a>/.test(h) && /posted 2d ago/.test(h) && /Lena Park<\/a>, note ready/.test(h) && /<i>Reserve<\/i>: <b>Lantern &lt;Labs&gt;<\/b>/.test(h),
  'candidates with job and LinkedIn links, posted Xd ago, contact; reserves marked; text escaped');
ok(/Applications: Careem \(Analyst\)/.test(h) && /Replies: Sami Noor at Quiet Co/.test(h) && /rejection from Foodics \(preview only/.test(h), "yesterday's applications and replies, and the inbox matches");
ok(/Groq: 150,000 tokens used today/.test(h) && /Serper credits left: 250/.test(h) && !/Hunter credits/.test(h), 'warnings: Groq past half the allowance, Serper under 300');
ok(!/token=|webhook|run_link|\/webhook\//i.test(h), 'no link that starts a run, and no token');

// ---- the hard check ----
const G = async (msg, me, cfg = on) => (await run('summary_guard.js', { 'Summary Build': [{ message: msg }] }, [me], cfg))[0];
const g1 = await G(m.message, { mail: null, userPrincipalName: ME });
ok(g1.url === `${C.endpoints.graph}/me/sendMail` && g1.request.message === undefined ? false : g1.request.message.toRecipients[0].emailAddress.address === ME, 'passes: one recipient, your own address, the signed-in mailbox');
const bad = async (msg, me, cfg) => (await G(msg, me, cfg)).blocked || '';
const to = a => ({ ...m.message, toRecipients: a.map(x => ({ emailAddress: { address: x } })) });
ok(/recipient is not your own/.test(await bad(to(['someone@else.example']), { mail: ME })), 'blocked: a different recipient');
ok(/2 recipients/.test(await bad(to([ME, 'boss@company.example']), { mail: ME })), 'blocked: a second recipient');
ok(/0 recipients/.test(await bad(to([]), { mail: ME })), 'blocked: no recipient');
ok(/Cc, Bcc or Reply-To/.test(await bad({ ...m.message, ccRecipients: [{ emailAddress: { address: 'x@y.example' } }] }, { mail: ME })), 'blocked: a Cc');
ok(/Cc, Bcc or Reply-To/.test(await bad({ ...m.message, bccRecipients: [{ emailAddress: { address: ME } }] }, { mail: ME })), 'blocked: a Bcc');
ok(/not the signed-in mailbox/.test(await bad(m.message, { mail: 'other@mailbox.example', userPrincipalName: 'other@mailbox.example' })), 'blocked: the mailbox is someone else');
ok(/could not read the signed-in mailbox/.test(await bad(m.message, { error: 'x' })), 'blocked: the mailbox address could not be read');
ok(/off/.test(await bad(m.message, { mail: ME }, { ...on, summary_email: { ...on.summary_email, enabled: false } })), 'blocked: switched off');
ok(/no own address/.test(await bad(m.message, { mail: ME }, { ...on, summary_email: { ...on.summary_email, to: '' } })), 'blocked: no own address set');
ok(/recipient is not your own/.test(await bad(to(['ME@mailbox.example.evil.example']), { mail: ME })), 'blocked: a look-alike address');

// ---- the failure email (On Error, with the failure path's own Config) ----
{
  const err = { execution: { id: 801, lastNodeExecuted: 'Score & Gates', error: { message: 'Something <broke>' } } };
  const f = (await run('summary_build.js', { 'On Error': [err] }, [{}], on, 'Failure Config'))[0];
  ok(f.message.subject === 'Job agent, Wed 18 Nov: the run failed' && /Score &amp; Gates/.test(f.message.body.content) && /Something &lt;broke&gt;/.test(f.message.body.content)
    && f.message.toRecipients[0].emailAddress.address === ME, 'a failed run: a short failure email to your own address (through the failure path\'s own Config)');
}
console.log(fails ? `FAILED: ${fails}` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
