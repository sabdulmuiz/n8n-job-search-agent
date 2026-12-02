// SUMMARY EMAIL, step 1 (Batch E5): the morning summary (after a live run) or, when the Error Trigger started this execution,
// a short failure email. Content: today's picks with links and pack folders, yesterday's applications and replies, new
// Pipeline rows, warnings. No links that start runs and no tokens. Off (summary_email.enabled false), dry runs: no item.
//@helpers
const E = CFG.summary_email || {};
if (!E.enabled || !clean(E.to)) return [];
const hx = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const a = (href, text) => /^https?:\/\//i.test(String(href || '')) ? `<a href="${hx(href)}">${hx(text)}</a>` : hx(text);
const dayName = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
let err = null;
try { err = $('On Error').first().json; } catch (e) { err = null; }
const msg = (subject, html) => [{ json: { message: { subject, body: { contentType: 'HTML', content: `<div style="font-family:Arial,sans-serif;font-size:14px">${html}</div>` },
  toRecipients: [{ emailAddress: { address: clean(E.to) } }] }, me_url: `${CFG.endpoints.graph}/me?$select=mail,userPrincipalName` } }];
if (err) {
  const ex = err.execution || {}, x = ex.error || {};
  return msg(`Job agent, ${dayName(CFG.today)}: the run failed`, `<p>Today's run (execution ${hx(ex.id || '?')}) stopped at <b>${hx(ex.lastNodeExecuted || (x.node && x.node.name) || 'an unknown step')}</b>.</p>`
    + `<p>Error: ${hx(String(x.message || 'no message').slice(0, 400))}</p><p>Nothing else was sent. The 08:45 review will look at it.</p>`);
}
if (CFG.dry_run || backlogRun()) return [];   // 2 Dec 2026 (Part G): no summary for the evening backlog run
const B = $('Build Run Output').first().json || {};
const run = B.run_row || {}, picks = B.picks || [], newRows = B.pipeline_rows || [];
const yday = xlDate(CFG.today) - 1;
let inbox = {};
try { inbox = ($('Inbox Match').first().json || {}).summary || {}; } catch (e) { inbox = {}; }
const applied = readRows('Read Pipeline').filter(r => Math.floor(Number(cellOf(r, 'Applied Date'))) === yday);
const replies = readRows('Read Outreach').filter(r => Math.floor(Number(cellOf(r, 'Reply Date'))) === yday);
const P = (CFG.daily_picks || {}).picks || 5, maxRows = E.max_new_rows || 15;
const parts = [];
// 2 Dec 2026 (B2, C8): Market focus line; "X roles ready to apply (target Y)"; the candidates the planner reviews at 09:30
const FOC = runFocus(), PS = B.pick_stats || {}, TGT = PS.target || appsTarget();
const ready = picks.filter(p => p.provisional).length;
if (FOC) parts.push(`<p><b>Market focus is set to ${hx(FOC)} on the Dashboard; set it to All markets to go back.</b></p>`);
parts.push(`<h3>${ready} roles ready to apply (target ${TGT})</h3><p>Provisional until the planner's review (09:30); packs follow at 11:15 for the final list. ${picks.length} candidates in all${PS.filled_80_84 ? `, ${PS.filled_80_84} filled from 80-84` : ''}.`
  + (picks.length < (PS.need || 0) ? ` Short: only ${picks.length} of ${PS.need} candidates found${FOC ? ' in ' + hx(FOC) : ''}${Number(run.topup_rounds) ? ` after ${run.topup_rounds} top-up round(s)` : ''}.` : '') + '</p>');
parts.push(picks.length ? '<ol>' + picks.map(p => `<li>${p.provisional ? '' : '<i>Reserve</i>: '}<b>${hx(p.company)}</b>, ${hx(p.role)} (${hx(p.market)}, fit ${hx(p.fit)}${p.filled_80_84 ? ', filled from 80-84' : ''}${p.posted_days_ago != null ? `, posted ${p.posted_days_ago}d ago` : ''}): ${a(p.apply_link || p.job_link, 'job')}`
  + (p.linkedin_link ? ` | ${a(p.linkedin_link, 'LinkedIn')}` : '')
  + (p.contact && p.contact.name ? `<br>Contact: ${a(p.contact.linkedin, p.contact.name)}${p.contact.note_ready ? ', note ready in Outreach' : ''}` : '') + '</li>').join('') + '</ol>' : '<p>No picks today.</p>');
parts.push('<h3>Yesterday</h3><ul>'
  + `<li>Applications: ${applied.length ? applied.map(r => hx(cellOf(r, 'Company')) + ' (' + hx(cellOf(r, 'Role')) + ')').join('; ') : 'none recorded'}</li>`
  + `<li>Replies: ${replies.length ? replies.map(r => hx(cellOf(r, 'Name')) + ' at ' + hx(cellOf(r, 'Company'))).join('; ') : 'none recorded'}</li>`
  + ((inbox.matched || []).length ? `<li>Inbox: ${inbox.matched.map(m => hx(m.type) + ' from ' + hx(m.company)).join('; ')}${inbox.write ? '' : ' (preview only: nothing changed in the tracker)'}</li>` : '')
  + ((inbox.not_matched || []).length ? `<li>Inbox, not matched: ${inbox.not_matched.length} (see inbox_${hx(CFG.today)}.json)</li>` : '') + '</ul>');
parts.push(`<h3>New Pipeline rows (${newRows.length})</h3>` + (newRows.length ? '<ul>' + newRows.slice(0, maxRows).map(r => `<li>${hx(r.Company)}, ${hx(r.Role)} (${hx(r.Market)}, Tier ${hx(r.Tier)}, fit ${hx(r['Fit Score'])}): ${a(r['Apply Link'] || r['Job Link'], 'job')}</li>`).join('')
  + (newRows.length > maxRows ? `<li>and ${newRows.length - maxRows} more in Pipeline</li>` : '') + '</ul>' : '<p>None.</p>'));
const warn = [];
// A3 (2 Dec 2026): the catch-up says it started on battery; a scheduled run goes by the browser reader's power check this morning
const bPower = (() => { try { const b = ($('Browser Jobs').first().json || {}).browser || {}; return String(b.written_at || '').slice(0, 10) === CFG.today ? (b.power || {}).source : ''; } catch (e) { return ''; } })();
if (CFG.power === 'battery' || (!CFG.power && bPower === 'on battery')) warn.unshift('Mac was on battery; plug it in overnight.');
const BG = (CFG.llm || {}).daily_budget || {};
if (Number(run.groq_limited) > 0) warn.push(`${run.groq_limited} role(s) left unscored at the Groq limit`);
if (Number(run.groq_tokens_day) >= (BG.allowance || 200000) * (BG.warn_share || 0.5)) warn.push(`Groq: ${Number(run.groq_tokens_day).toLocaleString('en-GB')} tokens used today`);
if (run.serper_credits_left !== '' && run.serper_credits_left != null && Number(run.serper_credits_left) < 300) warn.push(`Serper credits left: ${run.serper_credits_left}`);
if (run.hunter_credits_left !== '' && run.hunter_credits_left != null && Number(run.hunter_credits_left) < 10) warn.push(`Hunter credits left: ${run.hunter_credits_left}`);
if (Number(run.apify_usd_month) >= Number((((CFG.sources || {}).apify || {}).stop_usd) || 4.5) * 0.9) warn.push(`Apify this month: $${run.apify_usd_month}`);
if (clean(run.sources_broken)) warn.push(`Sources with nothing for a while: ${run.sources_broken}`);
// E (2 Dec 2026): never-researched companies left for backlog_warn_days live runs in a row
{ const nd = Number(CFG.backlog_warn_days || 5), rows = readRows('Read Runs').filter(r => lc(cellOf(r, 'mode')) === 'live' && clean(cellOf(r, 'backlog_never')) !== '').slice(-(nd - 1));
  if (Number(run.backlog_never) > 0 && rows.length >= nd - 1 && rows.every(r => Number(cellOf(r, 'backlog_never')) > 0)) warn.push(`${run.backlog_never} Target Companies never researched, ${nd} runs in a row (${run.backlog_overdue} overdue rechecks)`); }
if (Number(run.deferred_by_budget) > 0) warn.push(`${run.deferred_by_budget} companies left for the next run by the Groq budget guard`);
if ((B.expired || []).length) warn.push(`${B.expired.length} Shortlisted row(s) marked Expired (no longer on their board)`);
// 20 Nov 2026: an Expired row you had your own note on
for (const e of (B.expired || []).filter(x => x.own_note)) warn.push(`${e.company} (ID ${e.id}, ${e.role || ''}) is now Expired. Check: you had a note on this row ("${e.own_note}")`);
parts.push('<h3>Warnings</h3>' + (warn.length ? '<ul>' + warn.map(w => `<li>${hx(w)}</li>`).join('') + '</ul>' : '<p>None.</p>'));
parts.push(`<p style="color:#666">Run ${hx(run.run_id || CFG.run_id)}: ${hx(run.companies_in)} companies, ${hx(run.roles_scored)} roles scored, ${hx(run.holds)} holds, ${hx(run.runtime_sec)} s.</p>`);
const drafts = (B.outreach_rows || []).length;
const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
// 28 Nov 2026: the subject gives the backups too ("8 picks + 2 backups")
return msg(`Job agent, ${dayName(CFG.today)}${FOC ? ` [${FOC} focus]` : ''}: ${ready} roles ready to apply (target ${TGT}), ${n(newRows.length, 'new role')}, ${n(drafts, 'draft')}`, parts.join('\n'));
