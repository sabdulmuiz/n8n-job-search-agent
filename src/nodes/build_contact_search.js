// CONTACT SEARCH: Google (via Serper) for public LinkedIn profiles, one persona-ladder group at a time.
// Group 1 = hiring manager + team lead for the role's function. Group 2 runs once, only if group 1 found nobody.
//@helpers
const GROUP = __GROUP_INDEX__;
const s = $input.first().json;
const tracks = s.contact_tracks || [s.contact_track];
const rungs = (CFG.ladder_search_groups[GROUP] || []).filter(r => r !== 'founder' || s.startup);
// titles for every track among the postings, taking each track's titles in turn
const lists = rungs.flatMap(r => r === 'founder' ? [CFG.persona_ladder.founder] : tracks.map(t => (CFG.persona_ladder[t] || {})[r] || []));
const titles = [];
for (let i = 0; titles.length < 8 && i < 8; i++) for (const l of lists) if (l[i] && !titles.includes(l[i]) && titles.length < 8) titles.push(l[i]);
// a location word only when every posting is in the same (non-remote) market
const markets = s.contact_markets || [s.contact_market];
const mk = markets.length === 1 ? (CFG.markets[markets[0]] || {}) : {};
const loc = mk.search_name ? ` "${mk.search_name}"` : '';
const q = `site:linkedin.com/in "${s.linkedin_name}" (${titles.map(t => `"${t}"`).join(' OR ')})${loc}`;
return [{ json: { ...s, search: { group: GROUP, rungs, q, gl: (CFG.markets[markets[0]] || {}).gl || 'us', num: 10 } } }];
