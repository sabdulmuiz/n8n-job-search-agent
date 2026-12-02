// Checks the draft length rules: a 270-character first request, up to two requests to shorten, and the
// template fallback built in code when the model's note (or InMail) is still over the limit.
// Runs the real Check Draft Reply and Parse Drafts nodes on fictional data. Usage: node test/check_drafts.mjs
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const $now = { toFormat: () => '2026-11-07', toMillis: () => Date.now() };
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, $now, () => one({}), Date)[0].json;
const helpers = read('_helpers.js');
const H = body => new Function('$', helpers + '\n' + body)(n => one(n === 'Config' ? C : {}));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

const check = read('llm_check.js').replace('//@helpers', helpers).replace(/__STEP__/g, 'draft').replace(/__PICK_NODE__/g, 'Pick Model (Draft)').replace(/__KEY__/g, 'linkedin_note');
const parse = read('parse_draft.js').replace('//@helpers', helpers);
const ASK = C.ab_test.asks.hiring_manager[1], ME = C.sender_first_name;
const long = 'Hi Sara, I have applied for the Risk Data Analyst role on your team. Your work on credit risk models for instalment payments stood out to me. '
  + 'At Example Data Co my forecasts supported 1,000+ leads and I helped deliver 25% revenue growth across many accounts and regions, working with sales and finance every week. ' + ASK;
const reply = (note, extra = {}) => ({ choices: [{ message: { content: JSON.stringify({ linkedin_note: note, email_subject: '', email_body: '', inmail_subject: '', inmail_body: '', ...extra }) } }] });
const state = (extra = {}) => ({ company: 'Mirage Pay', role: 'Risk Data Analyst', track: 'BA', tier: 'A', market: 'Remote', contact_name: 'Sara Haddad', contact_role: 'Analytics Manager',
  linkedin_url: 'https://www.linkedin.com/in/sara-haddad', job_link: 'https://jobs.example/1', domain: 'miragepay.example', channel: 'linkedin', variant_id: '1', draft_ask: ASK,
  outreach_kind: 'hiring_manager', outreach_type: 'Hiring manager', want_inmail: false, holds: [], llm_slot: 'groq', llm_model_try: 'openai/gpt-oss-120b', llm_tried: ['groq'],
  llm_body: { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }] }, llm_log: [], llm_shorten_count: 0,
  allowed_text: [C.profile, ASK, 'Risk Data Analyst', 'Remote'].join(' '), ...extra });
const runCheck = (s, r) => new Function('$input', '$', check)(one(r), n => one(n === 'Pick Model (Draft)' ? s : n === 'Config' ? C : {}))[0].json;
const runParse = s => new Function('$input', '$', parse)(one(s), n => one(n === 'Config' ? C : {}))[0].json.row_result;

// 1. Settings and the first request
ok(C.limits.linkedin_note_max_chars === 300 && C.limits.linkedin_note_target_chars === 270 && C.limits.shorten_requests === 2, 'note: 300 limit, 270 asked for, up to 2 shortening requests');
ok(/"linkedin_note": "at most 270 characters/.test(read('build_draft_prompt.js').replace(/\$\{CFG\.limits\.linkedin_note_target_chars \|\| CFG\.limits\.linkedin_note_max_chars\}/, '270')), 'the first draft request asks for at most 270 characters');

// 2. An over-long reply twice: two requests to shorten on the same model, then passed on for the template
ok(long.length > 300, `fixture note is over the limit (${long.length} characters)`);
const c1 = runCheck(state(), reply(long));
ok(c1.llm_retry === true && c1.llm_shorten_count === 1 && c1.llm_shorten_slot === 'groq' && /Rewrite it to 270 characters or fewer/.test(c1.llm_body.messages.at(-1).content) && c1.llm_body.messages.at(-1).content.includes(ASK),
  'over 300: first request to shorten (to 270, same model, ask kept word for word)');
const c2 = runCheck({ ...state(), ...c1, llm_tried: ['groq'] }, reply(long + ' '));
ok(c2.llm_retry === true && c2.llm_shorten_count === 2 && c2.llm_body.messages.filter(m => m.role === 'user').length === 3, 'still over: second request to shorten');
const c3 = runCheck({ ...state(), ...c2, llm_tried: ['groq'] }, reply(long));
ok(c3.llm_retry === false && c3.llm_ok === true && c3.llm_shorten_count === 2 && c3.llm_attempts === 3, 'still over after two: no third request; passed on (3 calls)');
const c4 = runCheck({ ...state(), ...c1, llm_tried: ['groq'] }, reply('Hi Sara, short and fine. ' + ASK));
ok(c4.llm_retry === false && c4.llm_shorten_count === 1 && JSON.parse(c4.llm_response.choices[0].message.content).linkedin_note.startsWith('Hi Sara, short'), 'shortened under the limit on the first request: that note is used');

// 3. The template fallback
const row3 = runParse({ ...state(), ...c3, llm_ok: true });
const n3 = row3.outreach_row && row3.outreach_row['LinkedIn Note (draft)'];
ok(n3 && n3.length <= 300 && n3.startsWith('Hi Sara, I applied for the Risk Data Analyst role at Mirage Pay.') && n3.includes(C.fallback_proof.BA) && n3.endsWith(ASK + '\n' + ME),
  `template note: greeting, role, the BA proof point as written, the ask (${n3 && n3.length} characters)`);
ok(n3 && n3.includes('Your work on credit risk models for instalment payments stood out to me.'), 'template note keeps the model\'s personal line when it fits');
ok(/LinkedIn note \(the model's was \d+ characters\): draft built from template, after 2 requests to shorten it\./.test(row3.outreach_row.Notes), 'Notes say "draft built from template"');
ok(!row3.holds.length, 'no Holds row: the draft is in Outreach');
// personal line skipped when it would not fit; never over 300 for any track, ask and a very long title
ok(H(`return templateNote({ first: 'Sara', role: 'Risk Data Analyst', company: 'Kite Co', personal: 'x'.repeat(150) + '.', proof: proofFor('BA'), ask: ${JSON.stringify(ASK)}, max: 300 })`) === `Hi Sara, I applied for the Risk Data Analyst role at Kite Co. ${C.fallback_proof.BA} ${ASK}`,
  'a personal line that does not fit is skipped; the opener names the company (outreach-v12)');
const asks = Object.values(C.ab_test.asks).flatMap(a => Object.values(a));
const lens = []; for (const t of Object.keys(C.tracks)) for (const a of asks) for (const role of ['Analyst', 'Senior Strategy and Operations Associate, Founder\'s Office (Expansion, GCC and Pakistan)', 'R'.repeat(400)])
  lens.push(H(`return templateNote({ first: 'Maximilian-Alexander', role: ${JSON.stringify(role)}, company: 'Northern Analytics International Group', personal: 'Your team builds the forecasting models behind every launch.', proof: proofFor(${JSON.stringify(t)}), ask: ${JSON.stringify(a)}, max: 300 }).length`));
ok(lens.every(n => n <= 300), `template note fits 300 for every track, ask and title, including a 400-character title (longest ${Math.max(...lens)})`);
ok(Object.values(C.fallback_proof).every(pp => H(`return numbersNotIn(${JSON.stringify(pp)}, CFG.profile).length`) === 0), 'every proof point uses only numbers from the profile');
// numbers written as words count too
const notIn = (t, prof) => H(`return numbersNotIn(${JSON.stringify(t)}, ${JSON.stringify(prof)}).join()`);
const PROF = 'Example Data Co: 40% revenue growth at 35% conversion; 2,000+ qualified leads; 3 years in B2B sales.';
ok(H("return numbersIn('Two thousand leads, three months, twelve accounts, one hundred calls, 2,000+ and 83%.').join()") === '2000,83,2000,3,12,100',
  'numbers read from digits and from words (two thousand, three, twelve, one hundred)');
ok(notIn('I ran the full sales cycle and achieved 40% revenue growth at 35% conversion.', PROF) === '', 'proof point with only profile numbers: accepted');
ok(notIn('40% revenue growth at 35% conversion in four months.', PROF) === '4', 'a spelled-out number not in the profile ("four months"): rejected');
ok(notIn('Three years in B2B sales and two thousand qualified leads.', PROF) === '', 'a spelled-out number that is in the profile as digits ("three" = 3, "two thousand" = 2,000): accepted');
ok(notIn('Someone at the company had one of the best teams, with twenty accounts.', PROF) === '1,20', 'whole words only: "someone" is not a number, "one" and "twenty" are');

// 4. The InMail: same rules with its own limits
const IM = C.inmail;
const bigIm = { inmail_subject: 'Risk Data Analyst role - a quick question', inmail_body: 'Hi Sara,\n\n' + 'I built reports in SQL and Power BI. '.repeat(60) + '\n\n' + ASK + '\n\nAlex' };
const i1 = runCheck(state({ want_inmail: true }), reply('Hi Sara, short and fine. ' + ASK, bigIm));
ok(i1.llm_retry === true && /inmail_body is \d+ characters; the limit is 1900\. Rewrite it to 1700/.test(i1.llm_body.messages.at(-1).content) && !/linkedin_note is/.test(i1.llm_body.messages.at(-1).content),
  'InMail over 1900 characters: asked to shorten it (to 1700); the note within its limit is left alone');
const i3 = runCheck({ ...state({ want_inmail: true }), llm_shorten_count: 2, llm_shortening: true, llm_long_response: null }, reply('Hi Sara, short and fine. ' + ASK, bigIm));
const rowI = runParse({ ...state({ want_inmail: true }), ...i3, llm_ok: true });
const im = rowI.outreach_row['Email / InMail (draft)'];
ok(/^InMail\nSubject: Risk Data Analyst role at Mirage Pay\n\nHi Sara,\n\nI applied for the Risk Data Analyst role at Mirage Pay\./.test(im),
  'InMail still over after two requests: built from the template');
ok(im.length < IM.body_max_chars && im.includes(ASK) && /InMail \(the model's was \d+ characters\): draft built from template/.test(rowI.outreach_row.Notes) && rowI.outreach_row['LinkedIn Note (draft)'] === 'Hi Sara, short and fine. ' + ASK + '\n' + ME,
  'template InMail within its limits, with the ask; Notes say so; the note is the model\'s');

// 5. No ask configured (the asks keyed A/B instead of 1/2): held, never drafted without an ask
const rowNoAsk = runParse({ ...state({ draft_ask: '' }), llm_ok: true, llm_response: reply('Hi Sara, short. Could we talk?') });
ok(!rowNoAsk.outreach_row && /no ask set for Ask Variant 1/.test(rowNoAsk.holds[0].reason), 'no ask for the Ask Variant: held with the reason');

// outreach-v5: a team named as the contact's own only when their team is verified (7 Nov: "Your Security Squad's
// focus..." came from the posting, and the contact was a Marketing Analytics Manager)
const squad = "Hi Sara, I've applied for the Risk Data Analyst on your team. Your Security Squad's focus on access management stood out to me. " + C.fallback_proof.BA + ' ' + ASK;
const em = `Hi Sara,\n\nI've applied for the Risk Data Analyst role on your team. Your Security Squad's focus on access management stood out to me. ${C.fallback_proof.BA}\n\n${ASK}\n\nAlex`;
const rT = runParse({ ...state({ team_verified: false, channel: 'email' }), llm_ok: true, llm_response: reply(squad, { email_subject: 'Risk Data Analyst', email_body: em }) });
const nT = rT.outreach_row && rT.outreach_row['LinkedIn Note (draft)'], eT = rT.outreach_row && rT.outreach_row['Email / InMail (draft)'];
ok(nT === `Hi Sara, I've applied for the Risk Data Analyst at Mirage Pay. ${C.fallback_proof.BA} ${ASK}\n${ME}` && !/squad|your team/i.test(eT) && /role at Mirage Pay\. At Example/.test(eT),
  'team not verified: "on your team" becomes "at <company>" and the line giving them a team is dropped (note and email)');
ok(/Team line removed: Sara Haddad's team is not verified/.test(rT.outreach_row.Notes), 'Notes say the team line was removed');
const rV = runParse({ ...state({ team_verified: true }), llm_ok: true, llm_response: reply(squad) });
ok(rV.outreach_row['LinkedIn Note (draft)'] === squad + '\n' + ME, 'team verified (your Contact\'s LinkedIn, or named in the posting): the line stays');
const dp = read('build_draft_prompt.js');
ok(/teamVerified = \/your Contact's LinkedIn\|named in the posting\/i/.test(dp) && /RECIPIENT'S TEAM: /.test(dp) && !/Your team's work on/.test(dp) && /about the role: a product, a main responsibility or the area it covers/.test(dp),
  'the draft prompt says whether the team is known, and its example no longer says "Your team\'s work"');

// outreach-v6: no invented goals or work, and the sign-off is the sender's first name on its own line
const goal = `Hi Sara, I've applied for the Risk Data Analyst role. My goal is to move into credit risk. I have experience leading data science teams across Asia. ${C.fallback_proof.BA} ${ASK}`;
const emG = `Hi Sara,\n\nI've applied for the Risk Data Analyst role. I want to grow into a risk leader. ${C.fallback_proof.BA}\n\n${ASK}\n\nBest regards,\n${ME}`;
const rG = runParse({ ...state({ channel: 'email' }), llm_ok: true, llm_response: reply(goal + '\n\nThanks, ' + ME, { email_subject: 'Risk Data Analyst', email_body: emG }) });
const nG = rG.outreach_row['LinkedIn Note (draft)'], eG = rG.outreach_row['Email / InMail (draft)'];
ok(!/goal is|experience leading/.test(nG) && nG.includes(C.fallback_proof.BA) && nG.includes(ASK), 'a stated goal and work the profile does not describe are removed; the proof point and the ask stay');
ok(!/want to grow/.test(eG), 'a goal in the email is removed');
ok(nG.endsWith(ASK + '\n' + ME) && !/Thanks/.test(nG) && eG.endsWith(ASK + '\n\n' + ME) && !/regards/i.test(eG), `sign-off is just "${ME}" on its own line (the model's "Thanks," and "Best regards," replaced)`);
ok(nG.length <= 300, `the note with the sign-off stays within 300 characters (${nG.length})`);
ok(/Removed from the draft \(not in your profile, or a goal you did not state\): "My goal is to move into credit risk\."/.test(rG.outreach_row.Notes), 'Notes quote each removed line');

// sponsor-v1: drafts never mention visas or sponsorship
const visaNote = `Hi Sara, I've applied for the Risk Data Analyst role. I will not need visa sponsorship from January. ${C.fallback_proof.BA} ${ASK}`;
const rVisa = runParse({ ...state({ market: 'UK' }), llm_ok: true, llm_response: reply(visaNote), llm_model: 'openai/gpt-oss-120b' });
ok(!/visa|sponsor/i.test(rVisa.outreach_row['LinkedIn Note (draft)']) && rVisa.outreach_row["LinkedIn Note (draft)"].includes(ASK) && /visa sponsorship from January/.test(rVisa.outreach_row.Notes)
  && /Never mention visas, sponsorship/.test(read('build_draft_prompt.js')), 'a sentence about visas or sponsorship is removed (Notes quote it), and the prompt forbids it');

// outreach-v17 (18 Nov pm): a check never leaves a draft without its opening line; the template rebuilds it
const lostG = `Hi Sara, I've applied for the Risk Data Analyst role and won't need sponsorship. The role's focus on credit data stood out to me. ${C.fallback_proof.BA} ${ASK}`;
const rLG = runParse({ ...state(), llm_ok: true, llm_response: reply(lostG), llm_model: 'openai/gpt-oss-120b' });
const nLG = rLG.outreach_row['LinkedIn Note (draft)'];
ok(nLG.startsWith('Hi Sara, I applied for the Risk Data Analyst role at Mirage Pay.') && !/sponsor/i.test(nLG) && /LinkedIn note built from the template: a check removed the opening line/.test(rLG.outreach_row.Notes),
  'a greeting sentence a check removes: the note is rebuilt from the template (starts "Hi Sara"), and Notes say so');
const rVisaCo = runParse({ ...state({ company: 'Visa', role: 'Business Analyst Consultant' }), llm_ok: true, llm_response: reply(`Hi Sara, I've applied for the Business Analyst Consultant at Visa. ${C.fallback_proof.BA} ${ASK}`), llm_model: 'openai/gpt-oss-120b' });
ok(rVisaCo.outreach_row['LinkedIn Note (draft)'].startsWith("Hi Sara, I've applied for the Business Analyst Consultant at Visa."), 'a company called Visa keeps the greeting line as written');
// outreach-v17: employer and school names spelt as in the profile (Config profile_names)
const [emp, school] = C.profile_names;
const typo = emp.split(' ')[0] + ' ' + emp.split(' ').slice(1).join(' ').replace(/.$/, 'x');
const rSp = runParse({ ...state(), llm_ok: true, llm_response: reply(`Hi Sara, I've applied for the Risk Data Analyst role. At ${typo} and ${school.toUpperCase()} I learned a lot. ${C.fallback_proof.BA} ${ASK}`), llm_model: 'openai/gpt-oss-120b' });
const nSp = rSp.outreach_row['LinkedIn Note (draft)'];
ok(nSp.includes(`At ${emp} and ${school}`) && !nSp.includes(typo) && /Spelling put right: /.test(rSp.outreach_row.Notes), `a misspelt employer ("${typo}") and a school in capitals are spelt as in the profile; Notes say so`);
ok(H(`return fixProfileNames('Fabrikam & Partnrs and University of Northwnd, NWBS, Fabrikam & Co', ['Fabrikam & Partners', 'University of Northwind', 'NwBS']).text`) === 'Fabrikam & Partners and University of Northwind, NwBS, Fabrikam & Co',
  'fixProfileNames: near misses put right; a different name with the same first word is left alone');
ok(H(`return fixProfileNames('Unilever and Universal Studios', ['University of Northwind', 'NwBS']).text`) === 'Unilever and Universal Studios', 'fixProfileNames: other names are left alone');

// outreach-v7: relocation only in a UAE or Saudi role's draft; the role's own title in a recruiter draft
const relNote = "Hi Sara, I applied for the Risk Data Analyst role. I'm open to relocating to the UAE or Saudi Arabia. " + ASK;
const relNL = runParse({ ...state({ market: 'Netherlands' }), llm_ok: true, llm_response: reply(relNote), llm_model: 'openai/gpt-oss-120b' });
const relUAE = runParse({ ...state({ market: 'UAE' }), llm_ok: true, llm_response: reply(relNote), llm_model: 'openai/gpt-oss-120b' });
ok(!/relocat/i.test(relNL.outreach_row['LinkedIn Note (draft)']) && /relocat/i.test(relUAE.outreach_row['LinkedIn Note (draft)']),
  'a relocation sentence is removed from a Netherlands role\'s draft and kept for a UAE role');
const dp7 = read('build_draft_prompt.js').replace('//@helpers', helpers);
const dprompt = new Function('$input', '$', dp7)(one({ ...state({ market: 'Netherlands', role: 'Business Intelligence Specialist', contact_rung: 'recruiter', contact_role: 'Recruiter', track: 'BA' }), description: 'BI work.' }), n => one(n === 'Config' ? C : {}))[0].json;
const um = dprompt.llm_body.messages[1].content;
ok(/"Business Intelligence Specialist"/.test(um) && /"the Netherlands"/.test(um) && /Never mention relocating/.test(um) && !/relocat/i.test(um.split('TEMPLATE')[0]),
  'the draft request names the role\'s own title and "the Netherlands", and its profile leaves out relocation');

// B2 (outreach-v9): the role's own track proof point is in the prompt, and a draft without it is rebuilt from the template
const sal = C.fallback_proof.SALES;
const salGbp = sal.replace('$100k', C.currency_figures['$100k'].GBP);   // outreach-v16: a UK role's proof point in GBP (fixed figure)
const pr = new Function('$input', '$', dp7)(one({ ...state({ market: 'UK', role: 'Account Executive', track: 'SALES' }), description: 'Sales role.' }), n => one(n === 'Config' ? C : {}))[0].json;
ok(pr.proof_point === salGbp && pr.llm_body.messages[1].content.includes('PROOF POINT: ' + salGbp) && /use PROOF POINT \(the one for this role's track\)/.test(pr.llm_body.messages[0].content) && pr.allowed_text.includes(salGbp),
  'the draft request gives the role\'s own track proof point (SALES) and tells the model to use it');
const wrongProof = `Hi Sara, I applied for the Account Executive role. ${C.fallback_proof.BA} ${ASK}`;
const rP = runParse({ ...state({ market: 'UK', role: 'Account Executive', track: 'SALES', proof_point: sal }), llm_ok: true, llm_response: reply(wrongProof) });
ok(rP.outreach_row['LinkedIn Note (draft)'] === `Hi Sara, I applied for the Account Executive role at Mirage Pay. ${sal} ${ASK}\n${ME}` && /LinkedIn note built from the template: the model's did not use the SALES proof point/.test(rP.outreach_row.Notes),
  'a note with another track\'s proof point (BA for a SALES role) is rebuilt from the template with the SALES one, and Notes say so');
const rightProof = `Hi Sara, I applied for the Account Executive role. ${sal} ${ASK}`;
const rP2 = runParse({ ...state({ market: 'UK', role: 'Account Executive', track: 'SALES', proof_point: sal }), llm_ok: true, llm_response: reply(rightProof) });
ok(rP2.outreach_row['LinkedIn Note (draft)'] === rightProof + '\n' + ME && !/proof point/.test(rP2.outreach_row.Notes), 'a note that uses the role\'s proof point is kept as written');
const st = C.fallback_proof.STRAT;
const rP3 = runParse({ ...state({ role: 'Strategy Associate', track: 'STRAT', proof_point: st }), llm_ok: true, llm_response: reply(`Hi Sara, I applied for the Strategy Associate role. I built an n8n research and outreach agent that is open source. ${ASK}`) });
ok(!/proof point/.test(rP3.outreach_row.Notes), 'a proof point with no number counts when most of its words are there (reworded)');

// outreach-v16: money in drafts: the role's market currency by fixed figures only; any other figure and Remote stay in US dollars
const FIG = { '$24.5k': { AED: 'AED 90k', QAR: 'QAR 89k', SAR: 'SAR 92k', OMR: 'OMR 9.5k', GBP: '£19k', EUR: '€23k', PKR: 'PKR 7M' },
  '$250k': { AED: 'AED 918k', QAR: 'QAR 910k', SAR: 'SAR 938k', OMR: 'OMR 96k', GBP: '£190k', EUR: '€227k', PKR: 'PKR 69M' } };
const curPrompt = m => { const c = { ...C, currency_figures: FIG, profile: [...C.profile, 'Managed a $250k pipeline after a $24.5k investment; $0 running cost; a $2500k test.'] };
  const r = new Function('$input', '$', dp7)(one({ ...state({ market: m, role: 'Business Analyst', track: 'BA' }), description: 'BA work.' }), n => one(n === 'Config' ? c : {}))[0].json;
  return JSON.stringify(r.llm_body.messages) + JSON.stringify(r.allowed_text || ''); };
const cu = Object.fromEntries(['UAE', 'Qatar', 'Saudi Arabia', 'Pakistan', 'Oman', 'UK', 'Ireland', 'Netherlands', 'Remote'].map(m => [m, curPrompt(m)]));
const want = { UAE: ['AED 918k', 'an AED 90k'], Qatar: ['QAR 910k', 'QAR 89k'], 'Saudi Arabia': ['SAR 938k', 'SAR 92k'], Pakistan: ['PKR 69M', 'PKR 7M'], Oman: ['OMR 96k', 'an OMR 9.5k'],
  UK: ['£190k', '£19k'], Ireland: ['€227k', '€23k'], Netherlands: ['€227k', '€23k'] };
ok(Object.entries(want).every(([m, w]) => w.every(x => cu[m].includes(x)) && !/\$250k|\$24\.5k/.test(cu[m]) && cu[m].includes('$0 running cost') && cu[m].includes('$2500k')),
  'drafts: $250k and $24.5k become the fixed figure for UAE, Qatar, Saudi Arabia, Pakistan, Oman, UK, Ireland and the Netherlands; $0 and $2500k are never converted');
ok(/\$250k/.test(cu.Remote) && /\$24\.5k/.test(cu.Remote) && !/\b(SAR|PKR|OMR|AED|QAR) \d|£\d|€\d/.test(cu.Remote), 'drafts: Remote roles keep US dollars');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
