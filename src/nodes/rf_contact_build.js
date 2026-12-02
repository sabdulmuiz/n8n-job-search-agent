// ROLE-FIRST CONTACTS, step 2 (score-v22): a role-first company with a Tier A role and no contact (no usable job poster) gets
// one Google (Serper) search for the hiring manager or team lead of that role's function, in its market. At most
// sources.role_first.contact_serper_cap searches a run: this node's run count is the number of searches made so far (each
// run before this one made one, until the cap was reached).
//@helpers
const s = $input.first().json;
const cap = ((((CFG.sources || {}).role_first) || {}).contact_serper_cap) ?? 10;
const used = typeof $runIndex === 'number' ? $runIndex : 0;
const need = (s.roles_out || []).filter(r => r.tier === 'A' && !r.contact_name);
if (!need.length) return [{ json: { ...s, rf_search: null, rf_skip: '' } }];
if (used >= cap) return [{ json: { ...s, rf_search: null, rf_skip: `the role-first contact search cap (${cap} a run) was used` } }];
const tracks = [...new Set(need.map(r => r.track))];
const markets = [...new Set(need.map(r => r.market))];
const rungs = (CFG.ladder_search_groups[0] || ['hiring_manager', 'team_lead']).filter(r => r !== 'founder');
const lists = rungs.flatMap(r => tracks.map(t => (CFG.persona_ladder[t] || {})[r] || []));
// score-v23: with recruiter_fallback, the same search also asks for the company's recruiters (2 titles; 6 for the team)
const RF = (CFG.sources || {}).role_first || {};
const recr = RF.recruiter_fallback ? ['Recruiter', 'Talent Acquisition'] : [];
const nTeam = 8 - recr.length;
const titles = [];
for (let i = 0; titles.length < nTeam && i < 8; i++) for (const l of lists) if (l[i] && !titles.includes(l[i]) && titles.length < nTeam) titles.push(l[i]);
titles.push(...recr);
const mk = markets.length === 1 ? (CFG.markets[markets[0]] || {}) : {};
const loc = mk.search_name ? ` "${mk.search_name}"` : '';
const q = `site:linkedin.com/in "${s.linkedin_name || s.company}" (${titles.map(t => `"${t}"`).join(' OR ')})${loc}`;
return [{ json: { ...s, rf_search: { q, gl: (CFG.markets[markets[0]] || {}).gl || 'us', num: 10, rungs, used: used + 1 }, rf_skip: '' } }];
