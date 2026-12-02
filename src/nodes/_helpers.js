// ---- shared helpers (inserted by the build script) ----
const CFG = (() => { for (const n of ['Config', 'Failure Config', 'Refresh Config', 'Mark Config']) { try { return $(n).first().json; } catch (e) {} } throw new Error('no Config node ran'); })();   // Batch E5: the failure email's own copy of Config; score-v33: the Refresh Notes link's
const lc = s => String(s == null ? '' : s).toLowerCase();
const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text, word) => new RegExp('(^|[^a-z0-9])' + esc(lc(word).trim()) + '($|[^a-z0-9])', 'i').test(lc(text));
// Keyword matching for titles (score-v8): whole words, ignoring case, brackets and punctuation, with "&" read as
// "and". A title is tried with the words in brackets and without them, so "Risk (Data) Analyst" matches
// "risk data analyst" and "risk analyst".
// 29 Nov 2026: "Mgr", "Mgr." are read as Manager and "Snr", "Sr", "Sr." as Senior in every title check ("Senior Consultant / Mgr")
const expandAbbr = t => String(t == null ? '' : t).replace(/\bmgr(s?)\b\.?/gi, (m, s) => 'manager' + s).replace(/\b(?:snr|sr)\b\.?(?!\s*\d)/gi, 'senior');
const kwForms = t => {
  const base = lc(expandAbbr(t)).replace(/&/g, ' and ').replace(/['\u2019]/g, '');
  return [...new Set([base.replace(/[()\[\]{}]/g, ' '), base.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')]
    .map(x => x.replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim()))];
};
const hasKw = (text, kw) => { const k = kwForms(kw)[0]; return !!k && kwForms(text).some(f => (' ' + f + ' ').includes(' ' + k + ' ')); };
// score-v32 (19 Nov 2026 eve): one clean-up for every job text, title and salary, whatever the source. HTML entities (named and
// numeric, twice for double-encoded boards such as Greenhouse), UTF-8 read as Windows-1252 ("Â£", "â‚¬", "Ã©"), zero-width and
// odd spaces, and every kind of dash become plain text.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', pound: '£', yen: '¥', cent: '¢', dollar: '\u0024', ndash: '-', mdash: '-',
  minus: '-', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', sbquo: '‚', bdquo: '„', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', times: '×',
  deg: '°', shy: '', thinsp: ' ', ensp: ' ', emsp: ' ', zwj: '', zwnj: '', lrm: '', rlm: '', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', aacute: 'á', agrave: 'à',
  acirc: 'â', auml: 'ä', atilde: 'ã', aring: 'å', ouml: 'ö', oacute: 'ó', ocirc: 'ô', uuml: 'ü', uacute: 'ú', iacute: 'í', iuml: 'ï', ccedil: 'ç', ntilde: 'ñ', szlig: 'ß',
  oslash: 'ø', aelig: 'æ', laquo: '«', raquo: '»', frac12: '½', para: '¶', sect: '§' };
const decodeEnt = s => {
  let t = String(s == null ? '' : s);
  for (let i = 0; i < 3 && /&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i.test(t); i++)
    t = t.replace(/&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/gi, (m, e) => {
      if (e[0] === '#') { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
      const v = ENT[e] != null ? ENT[e] : ENT[e.toLowerCase()];
      return v == null ? m : (e[0] === e[0].toUpperCase() && e.length > 1 && /[a-z]/.test(e.slice(1)) && v.length === 1 && /\p{L}/u.test(v) ? v.toUpperCase() : v);
    });
  return t;
};
// Windows-1252 bytes 0x80-0x9F, for repairing UTF-8 that was read as 1252
const CP1252 = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const MOJI = /[Â-ô][\u0080-¿ŒœŠšŸŽžƒˆ˜–—‘-„†-•…‰‹›€™�]{1,3}/g;
const fixMojibake = s => String(s).replace(MOJI, run => {
  const b = [...run].map(ch => CP1252[ch] != null ? CP1252[ch] : ch.charCodeAt(0) <= 0xff ? ch.charCodeAt(0) : -1);
  if (b.includes(-1)) return run;
  const n = b[0] >= 0xf0 ? 4 : b[0] >= 0xe0 ? 3 : b[0] >= 0xc2 ? 2 : 0;
  if (n !== b.length || b.slice(1).some(x => (x & 0xc0) !== 0x80)) {
    // a lost last byte ("â€" + a replacement sign for a curly quote): keep the run as is
    return run;
  }
  const cp = n === 2 ? ((b[0] & 0x1f) << 6) | (b[1] & 0x3f) : n === 3 ? ((b[0] & 0x0f) << 12) | ((b[1] & 0x3f) << 6) | (b[2] & 0x3f)
    : ((b[0] & 0x07) << 18) | ((b[1] & 0x3f) << 12) | ((b[2] & 0x3f) << 6) | (b[3] & 0x3f);
  return cp >= 0x80 ? String.fromCodePoint(cp) : run;
});
const fixText = s => fixMojibake(decodeEnt(s))
  .replace(/[​-‍⁠﻿­]/g, '')
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')   // 27 Nov 2026: directional marks ("\u200fHead of HR")
  .replace(/[  -   　]/g, ' ')
  .replace(/[‐-―−﹘﹣－]/g, '-');
// score-v32: entities decoded first (so escaped tags are tags), tags removed, then the text cleaned (fixText)
const stripHtml = h => fixText(String(h || '').replace(/&(lt|gt|quot|#39|amp);/gi, m => ({ '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' })[m.toLowerCase()])
  .replace(/&(lt|gt|quot|#39|amp);/gi, m => ({ '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' })[m.toLowerCase()])
  .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// (the n8n Code sandbox has no URL class, so URLs are parsed with regular expressions)
const hostOf = u => { const m = String(u || '').trim().match(/^(?:[a-z]+:\/\/)?([^/?#:\s]+)/i); return m ? m[1].toLowerCase().replace(/^www\./, '') : ''; };
// One form of a link for comparing (score-v16): https, no www, no trailing slash, no tracking. Job-ID parameters stay
// (Greenhouse gh_jid, Ashby ashby_jid, jobId and the like), sorted, so "miragepay.example/jobs/search?gh_jid=1" and "...?gh_jid=2"
// are two postings, not one.
const URL_ID_PARAMS = ['gh_jid', 'ashby_jid', 'lever_jid', 'jobid', 'job_id', 'jid', 'jobreqid', 'reqid', 'job', 'id', 'posting_id', 'postingid', 'vacancyid', 'requisitionid'];
const canonUrl = u => {
  const t = lc(u).trim(), q = (t.split('#')[0].split('?')[1] || '');
  const ids = [...new Set(q.split('&').map(kv => kv.split('=')).filter(([k, v]) => URL_ID_PARAMS.includes(k) && v).map(([k, v]) => k + '=' + v))].sort();
  return t.split(/[?#]/)[0].replace(/^http:\/\//, 'https://').replace(/^https:\/\/www\./, 'https://').replace(/\/+$/, '') + (ids.length ? '?' + ids.join('&') : '');
};
const handleOf = u => { const m = String(u || '').match(/linkedin\.com\/in\/([^/?#]+)/i); return m ? decodeURIComponent(m[1]).toLowerCase() : ''; };
const rankOfMarket = m => { const i = CFG.market_priority.findIndex(g => g.includes(m)); return i < 0 ? 99 : i; };
const normMarket = m => { const t = lc(m).trim(); if (!t) return ''; for (const [k, v] of Object.entries(CFG.markets)) { if (lc(k) === t || v.aliases.some(a => a === t)) return k; } return clean(m); };
// Which of my markets does a location string fall in? (score-v10) A named market wins; a remote role with no limit, or
// limited to an OK region (anywhere, EMEA, your region), is Remote; a remote role limited to a place outside your
// markets is Other, with a note for Notes ("US only: needs US work authorisation"). A non-remote role elsewhere is ''.
// score-v11: a remote role limited to a country in remote_ok_limits (the US) is Remote, with auth_check set: the posting's
// text then decides (workAuthNeeded). guessPlace false: only named places count (for text that is not a location, such as
// a title or a search snippet), so "GTM Engineer As our..." is never read as a place.
// the places a location lists, as written ("San Francisco, Seattle, California and 4 more"); '' when none
const placesNamed = raw => {
  const filler = new Set([...(CFG.remote_filler_words || []), ...CFG.markets.Remote.aliases.flatMap(a => a.split(' '))]);
  const parts = [...new Set(String(raw || '').split(/[;|\n]+/).map(x => clean(x.replace(/\bremote\b\s*[-–:,]?\s*/gi, '').replace(/[()\[\]]/g, ' ').replace(/^[\s,:–-]+|[\s,:–-]+$/g, '')))
    .filter(x => x.split(/[^\p{L}]+/u).some(w => w.length > 1 && !filler.has(lc(w)))))];
  return parts.length ? parts.slice(0, 3).join(', ') + (parts.length > 3 ? ` and ${parts.length - 3} more` : '') : '';
};
const marketInfo = (loc, isRemote, opts) => {
  const guessPlace = !opts || opts.guessPlace !== false;
  const raw = String(loc || ''), text = lc(raw).replace(/[()\[\]{}]/g, ' ');
  const remote = !!isRemote || CFG.markets.Remote.aliases.some(a => hasWord(text, a));
  for (const m of CFG.market_priority.flat()) {
    if (m === 'Remote' || m === 'Other') continue;
    if (CFG.markets[m] && CFG.markets[m].aliases.some(a => hasWord(text, a))) return { market: m, note: '' };
  }
  // 29 Nov 2026: a two-letter country code alone or after the last comma ("GB", "Belfast, GB": JSearch) is that market's gl code
  const cc = raw.match(/(?:^|,\s*)([A-Z]{2})\s*$/);
  if (cc) { const m = Object.keys(CFG.markets).find(k => k !== 'Remote' && lc(CFG.markets[k].gl || '') === lc(cc[1])); if (m) return { market: m, note: '' }; }
  if (!remote) return { market: '', note: '' };
  if ((CFG.remote_ok_words || []).some(w => hasWord(text, w))) return { market: 'Remote', note: '' };
  const home = CFG.home_country || 'your country';
  // score-v17: limited to the US, a US state or US places: Other, held as "Needs US residence" (us_residence)
  const usPlace = (CFG.us_place_words || []).filter(w => hasWord(text, w));
  const usWords = ((CFG.remote_limited || []).find(x => x[0] === 'US') || [, []])[1];
  if (usPlace.length || usWords.some(w => hasWord(text, w)) || /(^|[\s;,(])us-[a-z]{2}\b/i.test(raw)) {
    const name = placesNamed(raw, home) || 'the US';
    return { market: 'Other', label: 'US', us_residence: true, note: `Needs US residence: limited to ${name}.` };
  }
  for (const [label, words, note] of CFG.remote_limited || []) {
    if (words.some(w => hasWord(text, w)) || (label === 'US' && /(^|[\s;,(])us-[a-z]{2}\b/i.test(raw))) {
      if ((CFG.remote_ok_limits || []).includes(label)) return { market: 'Remote', label, note: '', auth_check: label };
      return { market: 'Other', label, note: String(note || `${label} only: check you can work from {home}`).replace('{home}', home) + '.' };
    }
  }
  if (!guessPlace) return { market: 'Remote', note: '' };
  const filler = new Set([...(CFG.remote_filler_words || []), ...CFG.markets.Remote.aliases.flatMap(a => a.split(' '))]);
  const place = text.split(/[^\p{L}]+/u).filter(w => w.length > 1 && !filler.has(w));
  if (place.length) {
    // score-v16: the places as the posting lists them ("San Francisco, Seattle, California and 9 more"), not loose words
    const name = placesNamed(raw) || place.slice(0, 3).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    return { market: 'Other', label: name, note: `Limited to ${name}: check you can work from ${home}.` };
  }
  return { market: 'Remote', note: '' };
};
// 29 Nov 2026: the job's market from its own text when the source gives no usable location: the title ("Business Analyst -
// London"), then a location phrase in the description ("Location: Dubai", "based in Amsterdam", "office in Dublin"). Returns
// { market, where } or null. Other and unknown places give null.
const textMarket = (title, desc) => {
  const ok = mi => mi && mi.market && mi.market !== 'Other' && !mi.us_residence;
  const t = String(title || '').split(/\s[-–—|@]\s|\s-|-\s|,|\(/).slice(1).join(' ');
  if (t) { const mi = marketInfo(t, false, { guessPlace: false }); if (ok(mi) && mi.market !== 'Remote') return { market: mi.market, where: 'title' }; }
  const d = String(desc || '').slice(0, 6000);
  for (const m of d.matchAll(/\b(?:job )?(?:location|based in|office in|located in|work location|place of work)\b\s*[:\-]?\s*([^\n.;|]{2,80})/gi)) {
    const mi = marketInfo(m[1], /\bremote\b/i.test(m[1]), { guessPlace: false });
    if (ok(mi)) return { market: mi.market, where: 'job text' };
  }
  return null;
};
const marketOfLocation = (loc, isRemote) => marketInfo(loc, isRemote).market;
// score-v11: the posting's own words asking for a country's work authorisation, address or residence (Config work_auth_patterns);
// '' when none. The quote is the words around the match.
const workAuthNeeded = (text, label, opts) => {
  for (const pat of ((CFG.work_auth_patterns || {})[label] || [])) {
    if (opts && opts.noSponsor && /sponsor/.test(pat)) continue;
    const m = String(text || '').match(new RegExp(pat, 'i'));
    if (m) return quoteAround(String(text), m.index, m[0].length);
  }
  return '';
};
// 20 Nov 2026: residence or a work permit asked for in a market you need a visa for (Config residence_check; the UK keeps its
// own sponsor rules, Remote and Other their US check). Returns { quote, country } or null.
const residenceNeeded = (text, market) => {
  const RC = CFG.residence_check || {};
  if (RC.enabled === false || !market) return null;
  // 21 Nov 2026: Other (a place outside your markets) is checked too, against every place name (other_places and the markets)
  const other = market === 'Other' && RC.check_other !== false;
  if (!other && (RC.skip_markets || ['UK', 'Remote', 'Other']).includes(market)) return null;
  const M = (CFG.markets || {})[market];
  if (!other && (!M || !M.needs_sponsorship)) return null;
  const t = String(text || '');
  const names = other ? [...(CFG.other_places || []), ...Object.entries(CFG.markets || {}).filter(([k]) => !['Other', 'Remote'].includes(k)).flatMap(([, v]) => v.aliases)] : M.aliases;
  const alt = '(?:the\\s+)?(?:' + [...new Set(names)].filter(a => a.length >= 3).map(a => esc(a).replace(/\\\./g, '\\.?')).join('|') + ')';
  const pats = [
    `\\b(?:must|need to|needs to|required to|should|have to)\\s+(?:already\\s+|currently\\s+)?be\\s+(?:based|located)\\s+in\\s+${alt}\\b`,
    `\\bbased in ${alt}\\s+(?:or|and|/)\\s+${alt}\\b(?=[^.\\n]{0,80}\\b(?:right to work|work permit|work authori[sz]ation|visa|residen))`,
    `\\b(?:cannot|can't|can not|unable to|not able to)\\s+(?:offer\\s+|provide\\s+|support\\s+)?(?:a\\s+)?(?:visa|work permit)\\b`,
    `\\byou\\s+(?:already|currently)\\s+(?:reside|live)\\s+in\\s+${alt}\\b`,
    `\\bnot eligible for (?:visa |work permit )?sponsorship\\b`,
    `\\b(?:must|need to|needs to|required to|should|have to)\\s+(?:\\w+\\s+){0,2}?(?:already\\s+|currently\\s+)?(?:reside|live|be living|be resident|be a resident|be residing)\\s+(?:\\w+\\s+){0,2}?in\\s+${alt}\\b`,
    `\\b(?:already|currently)\\s+(?:based|living|residing|located|resident)\\s+in\\s+${alt}\\b`,
    `\\b(?:residents?|residency)\\s+(?:of|in)\\s+${alt}\\s+(?:only|required|is required|is a must)`,
    `\\b(?:valid|existing|current|own)\\s+(?:${alt}\\s+)?(?:right to work|work (?:authori[sz]ation|permit)|residence (?:permit|visa)|residency(?: visa)?|work visa|visa)\\b(?:\\s+(?:\\w+\\s+){0,3}?(?:in|for)\\s+${alt}\\b)?`,
    `\\b(?:no|not|unable to|cannot|can't|do not|don't|will not|won't)\\s+(?:be\\s+)?(?:able to\\s+)?(?:offer\\s+|provide\\s+|support\\s+|providing\\s+|offering\\s+)?(?:visa\\s+|work permit\\s+|employment\\s+)?sponsor`,
    `\\bvisa sponsorship (?:is\\s+)?(?:not|unavailable|isn't)\\b`,
    // 28 Nov 2026: "open only to candidates based in the UAE", "candidates based in the UAE only", "local candidates only", "UAE residents only"
    `\\b(?:only\\s+)?open\\s+(?:only\\s+)?to\\s+(?:candidates|applicants|people|individuals|those|residents)\\s+(?:who\\s+are\\s+)?(?:currently\\s+|already\\s+)?(?:based|living|residing|located|resident)\\s+in\\s+${alt}\\b(?![^.\\n]{0,50}\\b(?:or|and)\\s+(?:those\\s+)?(?:willing|able|happy|open|ready)\\s+to\\s+relocate)`,
    `\\b(?:candidates|applicants)\\s+(?:who\\s+are\\s+)?(?:currently\\s+|already\\s+)?(?:based|living|residing|located)\\s+in\\s+${alt}\\s+only\\b`,
    `\\blocal\\s+(?:candidates|applicants|residents|hires?)\\s+only\\b`,
    `\\b${alt}\\s+(?:residents?|nationals?\\s+(?:or|and)\\s+residents?|residence\\s+visa\\s+holders?)\\s+only\\b`
  ];
  for (const pat of pats) {
    const m = t.match(new RegExp(pat, 'i'));
    if (!m) continue;
    // the valid-visa wording counts only when it names this market or a work permit / residence ("valid driving licence" never)
    if (/valid|existing|current|own/i.test(m[0].split(/\s+/)[0]) && !new RegExp(alt, 'i').test(m[0]) && !/right to work|authori|permit|residen/i.test(m[0])) continue;
    const named = other ? (names.find(a => a.length >= 3 && hasWord(m[0], a)) || '') : '';
    return { quote: quoteAround(t, m.index, m[0].length), country: other ? (named ? named.replace(/\b\w/g, c => c.toUpperCase()) : 'the posting\'s country') : market };
  }
  const eu = t.match(/\bEU\s+(?:citizens?|citizenship|nationals?|passport(?:\s+holders?)?)\s*(?:only|required|is required)|\b(?:only|must be(?: an?)?)\s+EU\s+(?:citizens?|nationals?)\b/i);
  if (eu) return { quote: quoteAround(t, eu.index, eu[0].length), country: other || (RC.eu_markets || []).includes(market) ? 'EU' : market };
  return null;
};
// 28 Nov 2026: a posting that reads like a paid job-assistance service or a home-based "task" job (Config task_job): a strong
// phrase alone, a weak one ("never pay a fee", which real employers also write) only with a second phrase. Returns the quote or ''.
const taskJobQuote = text => {
  const T = CFG.task_job || {}, t = String(text || '');
  if (T.enabled === false || !t) return '';
  const hit = list => { for (const p of list || []) { const m = t.match(new RegExp(p, 'i')); if (m) return quoteAround(t, m.index, m[0].length); } return ''; };
  const strong = hit(T.strong);
  if (strong) return strong;
  const weak = (T.weak || []).map(p => t.match(new RegExp(p, 'i'))).filter(Boolean);
  return weak.length >= 2 ? quoteAround(t, weak[0].index, weak[0][0].length) : '';
};
// 20 Nov 2026: the posting's own text puts the job on site in a place outside your markets ("on-site in Alexandria, Egypt",
// "Location: Cairo"). A window that also names one of your markets (or remote) is never read as elsewhere. Returns { place, quote } or null.
const onsiteElsewhere = text => {
  const t = String(text || ''), places = CFG.other_places || [];
  if (!places.length) return null;
  const mine = Object.entries(CFG.markets || {}).filter(([k]) => k !== 'Other').flatMap(([, v]) => v.aliases);
  const re = /\b(?:on-?\s?site|in[- ]office|office[- ]based|in[- ]person|work(?:ing)? from (?:our|the) office|(?:job |work )?location)\b\s*(?:[:\-–]|\s+(?:(?:role|position|job|work|based)\s+){0,2}(?:in|at|from)\b)/gi;
  let m;
  while ((m = re.exec(t))) {
    const win = t.slice(m.index + m[0].length, m.index + m[0].length + 60).split(/[.\n;|]/)[0];
    if (mine.some(a => hasWord(win, a))) continue;
    const p = places.find(x => hasWord(win, x));
    if (p) {   // the place as written, up to the last comma-separated part that names one ("Alexandria, Egypt")
      const parts = win.split(','), lastHit = parts.reduce((k, x, i) => places.some(w => hasWord(x, w)) ? i : k, -1);
      return { place: clean(parts.slice(0, lastHit + 1).join(',')).replace(/^(?:our|the)\s+/i, '').slice(0, 50), quote: quoteAround(t, m.index, m[0].length + win.length) };
    }
  }
  return null;
};
// score-v25: Groq tokens. This run's: the last call recorded by each run of the three reply checks (their llm_hist ends
// with that call's real tokens, from the API's usage). Today's earlier runs: the Runs table's groq_tokens on today's date.
// C3: a slot's use in this run: requests and real tokens, one per reply check (errors and quota refusals count as requests)
const slotRunUse = slot => { const seen = new Set(); let calls = 0, tok = 0;
  for (const node of ['Check Score Reply', 'Check Draft Reply', 'Check Discover Reply', 'Check Rescore Reply']) {
    for (let i = 0; i < 1000; i++) {
      let items; try { items = $(node).all(0, i); } catch (e) { break; }
      if (!items || !items.length) break;
      let fresh = false;
      for (const it of items) { const h = ((it.json || {}).llm_hist || []).slice(-1)[0]; if (!h || seen.has(node + h.t)) continue; seen.add(node + h.t); fresh = true; if (h.slot === slot) { calls++; tok += Number(h.tok) || 0; } }
      if (!fresh) break;
    }
  }
  return { calls, tok }; };
// C3: Gemini's free tier allows about 20 requests a day: this run's plus today's earlier Runs rows (gemini_requests); a slot
// with a daily_requests cap is left out of every step's order once today's requests reach it
// A provider whose quota resets in another time zone (quota_tz: Gemini at midnight Pacific, 13:00 PKT in winter) counts Runs
// rows from that midnight on; Runs dates are in the workflow's time zone (time_zone).
const tzOffsetMin = (ms, tz, fallback) => {
  try { const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms));
    const g = t => Number((p.find(x => x.type === t) || {}).value);
    const v = (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - Math.floor(ms / 60000) * 60000) / 60000;
    return Number.isFinite(v) ? v : fallback; } catch (e) { return fallback; } };
const quotaDayStart = (tz, fallbackMin) => {
  const now = CFG.started_ms || Date.now(), q = tzOffsetMin(now, tz, fallbackMin), home = tzOffsetMin(now, CFG.time_zone || 'Asia/Karachi', 300);
  const startUtc = Math.floor((now + q * 60000) / 86400000) * 86400000 - q * 60000;
  return (startUtc + home * 60000 - XL_EPOCH) / 86400000; };
const slotDayBefore = (slot, col) => { let n = 0; const today = xlDate(CFG.today), P = ((CFG.llm || {}).providers || {})[slot] || {};
  const from = P.quota_tz ? quotaDayStart(P.quota_tz, P.quota_utc_offset_min != null ? P.quota_utc_offset_min : -480) : null;
  try { for (const r of readRows('Read Runs')) { const d = Number(cellOf(r, 'date')); if (from != null ? d >= from - 1e-6 : Math.floor(d) === today) n += Number(cellOf(r, col)) || 0; } } catch (e) { }
  return n; };
const geminiToday = () => slotDayBefore('gemini', 'gemini_requests') + slotRunUse('gemini').calls;
const slotUsable = k => { const P = (CFG.llm.providers || {})[k]; if (!P) return false; return !(P.daily_requests > 0 && k === 'gemini' && geminiToday() >= P.daily_requests); };
// 17 Nov 2026: Groq's limits are per model (the console's Limits page) and its day is the UTC day (00:00 UTC = 05:00 PKT). Each
// reply's tokens are counted under the model that answered (llm_hist .model); the main model is daily_budget.slot's model.
// Runs: groq_tokens = the main model's tokens this run, groq_tokens_day = its UTC-day total, groq_fallback_tokens = any other
// Groq model's tokens this run (a scoring fallback, once one is switched on).
const groqMain = () => (((CFG.llm || {}).providers || {})[((CFG.llm || {}).daily_budget || {}).slot || 'groq'] || {}).model || '';
const isGroqSlot = k => k === (((CFG.llm || {}).daily_budget || {}).slot || 'groq') || /groq\.com/.test((((CFG.llm || {}).providers || {})[k] || {}).base_url || '');
const groqRunByModel = () => { const seen = new Set(), by = {};
  for (const node of ['Check Score Reply', 'Check Draft Reply', 'Check Discover Reply', 'Check Rescore Reply']) {
    for (let i = 0; i < 1000; i++) {
      let items; try { items = $(node).all(0, i); } catch (e) { break; }
      if (!items || !items.length) break;
      let fresh = false;
      for (const it of items) { const h = ((it.json || {}).llm_hist || []).slice(-1)[0]; if (!h || seen.has(node + h.t)) continue; seen.add(node + h.t); fresh = true;
        if (!isGroqSlot(h.slot)) continue;
        const m = h.model || ((CFG.llm.providers || {})[h.slot] || {}).model || h.slot; by[m] = (by[m] || 0) + (Number(h.tok) || 0); }
      if (!fresh) break;
    }
  }
  return by; };
const groqRunTokens = (model = groqMain()) => groqRunByModel()[model] || 0;
const groqFallbackRunTokens = () => Object.entries(groqRunByModel()).filter(([m]) => m !== groqMain()).reduce((a, [, n]) => a + n, 0);
const groqDayBefore = (model = groqMain()) => { let n = 0; const from = quotaDayStart('UTC', 0), col = model === groqMain() ? 'groq_tokens' : 'groq_fallback_tokens';
  try { for (const r of readRows('Read Runs')) if (Number(cellOf(r, 'date')) >= from - 1e-6) n += Number(cellOf(r, col)) || 0; } catch (e) { }
  return n; };
const groqBudget = (model = groqMain()) => { const B = (CFG.llm || {}).daily_budget || {}, before = groqDayBefore(model), run = groqRunTokens(model), day = before + run, stop = Number(B.stop_scoring_at || Infinity);
  return { model, before, run, day, stop, allowance: Number(B.allowance || 0), over: day >= stop }; };
const fmtN = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
// the "(model limit)" Holds row: when roles were left unscored at the limit, or a Run Now started past warn_share of the
// allowance (the Dashboard warns too); null otherwise
const groqLimitHold = (GB, limitedRoles, trigger) => {
  const B = (CFG.llm || {}).daily_budget || {}, warnAt = Number(B.allowance || 0) * Number(B.warn_share || 0.5);
  const lateRunNow = trigger === 'button' && warnAt > 0 && GB.before >= warnAt;
  if (!limitedRoles && !lateRunNow) return null;
  return holdRow('(model limit)', '', 'model limit', [
    lateRunNow ? `Run Now started with ${fmtN(GB.before)} Groq tokens already used today (over ${Math.round(Number(B.warn_share || 0.5) * 100)}% of about ${fmtN(B.allowance)}).` : '',
    `This run used ${fmtN(GB.run)}; today ${fmtN(GB.day)}. Scoring stops at ${fmtN(B.stop_scoring_at)}.`,
    limitedRoles ? `${limitedRoles} role${limitedRoles === 1 ? '' : 's'} not scored (model limit): they come back next run.` : 'No role was left unscored.'
  ].filter(Boolean).join(' '), '', '');
};
// 18 Nov 2026: a V.I.E. posting (vie_patterns): the words matched, or ''
const vieQuote = text => { for (const [pat, fl] of (CFG.vie_patterns || [])) { const m = String(text || '').match(new RegExp(pat, fl || '')); if (m) return clean(m[0]); } return ''; };
// score-v24: a posting that asks for a security clearance (clearance_patterns): the quote, or ''. A match preceded within 40
// characters by "no", "not" or "without" (in the same sentence) does not count.
const clearanceNeeded = text => {
  const t = String(text || ''), neg = new RegExp(CFG.clearance_negations || '$^', 'i');
  for (const pat of (CFG.clearance_patterns || [])) {
    const re = new RegExp(pat, 'gi'); let m;
    while ((m = re.exec(t))) { if (!neg.test(t.slice(Math.max(0, m.index - 40), m.index))) return quoteAround(t, m.index, m[0].length); if (!m[0].length) re.lastIndex++; }
  }
  return '';
};
// score-v11: years of experience a posting asks for, however it is worded ("6+ years in software engineering", "minimum of
// 4 years", "at least five years", "3-5 yrs"). The largest minimum counts; a company's own age ("for over 20 years",
// "founded 10 years ago") and "3-year contract" do not. { n: 0 } when none is stated.
const YEAR_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15 };
const YEARS_ASK = /\b(you|your|you'?ll|you'?ve|you'?re|candidates?|ideal|required|requirements?|requires?|minimum|min|at least|must|should|bring|proven|track record|background|qualifications?|experienced?|exp|professional)\b/i;
// or the years are followed by what a candidate brings ("3+ years in B2B sales", "2 years' SaaS experience")
const YEARS_AFTER = /^\s*(?:\+\s*)?(?:['\u2019]s?\s*)?(?:of|in|within|at|on|as|working)?\s*(?:(?:a|an|the|relevant|related|direct|hands-on|professional|full-time|b2b|saas|commercial|similar|data|business)\s+){0,3}(?:experience|exp|sales|selling|quota|b2b|saas|analytics|analysis|role|roles|position|industry|consulting|banking|finance|operations|revops|marketing|account|business|customer|product|engineering|software|tech)\b/i;
const sentenceAround = (t, i, len) => {
  let a = i, b = i + len;
  while (a > 0 && i - a < 240 && !/[.!?•;\n]/.test(t[a - 1])) a--;
  while (b < t.length && b - i < 240 && !/[.!?•;\n]/.test(t[b])) b++;
  return t.slice(a, b);
};
const yearsIn = text => {
  const t = String(text || '');
  // C3: "five or more years", "3 or more years", "two plus years" too
  const re = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen)\s*\+?\s*(?:(?:-|–|to)\s*(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*\+?\s*)?(?:(?:or\s+more|or\s+above|plus)\s+)?(?:years?|yrs?)\b(?!-)/gi;
  let best = { n: 0, quote: '' }, m;
  while ((m = re.exec(t))) {
    const before = lc(t.slice(Math.max(0, m.index - 40), m.index)), after = lc(t.slice(m.index + m[0].length, m.index + m[0].length + 30));
    if (/(\bfor\s+(over|more than|nearly|almost|about|around|the past|the last)|\bsince|\bfounded|\bestablished|\bpast|\blast|\bnext|\bwithin|\bin business|\bevery|\bover the)\s*(over|more than|nearly|almost|about|around|the|of)?\s*$/.test(before)) continue;
    // facts about the company or its staff ("average employee tenure is over 5 years")
    if (/\b(tenure|history|anniversary|average|team members)\b/.test(before) || /\b(is|are|was|been)\s+(over|more than|nearly|almost|about|around)\s*$/.test(before)) continue;
    if (/^\s*(ago|old|of age|in business|history|running|and counting|of (our|the company|operation)|young|warranty|contract|term|plan|or (over|older|above))/.test(after)) continue;
    // score-v23: an age ("be 18 years or over", "aged 18+") is not experience
    if (/\b(be|aged?|over the age of|at least the age of)\s*$/.test(before)) continue;
    // score-v16: only years asked of you count: the sentence must be about the candidate (experience, minimum, required,
    // you, your ...). "Maia combines 15 years of data expertise with agentic AI" is company copy.
    // 21 Nov 2026: residence, citizenship or clearance years are not experience ("requires 5 years (continuous) residence")
    if (/^\s*(?:\([^)]{0,20}\)\s*)?(?:of\s+)?(?:(?:continuous|consecutive|uk|lawful|permanent|prior)\s+){0,2}(?:residen\w*|citizenship|nationality|clearance|vetting|living|lived)\b/.test(after)
      || /\b(?:resided|lived|residen\w*|citizenship|clearance|vetting)\b[^.;\n]{0,30}$/.test(before)) continue;
    if (!YEARS_ASK.test(sentenceAround(t, m.index, m[0].length)) && !YEARS_AFTER.test(after)) continue;
    const n = YEAR_WORDS[lc(m[1])] || Number(m[1]);
    const hiM = m[0].match(/(?:-|–|to)\s*(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/i);
    const hi = hiM ? (YEAR_WORDS[lc(hiM[1])] || Number(hiM[1])) : 0;
    if (n > best.n && n < 30) best = { n, quote: quoteAround(t, m.index, m[0].length), hi: hi > n ? hi : 0 };
    else if (n === best.n && hi > (best.hi || 0)) best = { ...best, hi, quote: quoteAround(t, m.index, m[0].length) };
  }
  return best;
};
// 21 Nov 2026 (approved by Muiz): a range ("3 to 5 years", "3-5+ years") whose top is above max_years_required, on a
// Manager / Head / Lead / Senior / Sr title, is held: the lower figure is read only for other titles. Returns the quote or ''.
const YEARS_RANGE_TITLE = /\b(manager|head|lead|senior|sr)\b/i;
const yearsRangeSenior = (title, text) => {
  if (!YEARS_RANGE_TITLE.test(expandAbbr(title))) return '';
  const y = yearsIn(text);
  return y.hi && y.hi > CFG.max_years_required && y.n <= CFG.max_years_required ? y.quote : '';
};
const yearsRangeReason = q => `Years asked above ${CFG.max_years_required} (range, senior title): "${q}"`;
// Contact choice (score-v10): the teams a text names (Config contact_teams), the role's own team, and whether a
// contact's headline fits the role's team and region. A headline that names no team or region passes that check.
const teamsIn = text => Object.entries(CFG.contact_teams || {}).filter(([, words]) => words.some(w => hasKw(text, w))).map(([t]) => t);
const roleTeam = (title, track) => teamsIn(title)[0] || (CFG.contact_team_by_track || {})[track] || '';
// C3: recruiters, talent and HR people (typed Recruiter in Outreach); retail floor and store titles are never a contact;
// anyone else must name a function in their title that fits the role's team (a bare "Director" or "Manager" does not)
const CONTACT_HR = /\b(recruit\w*|talent|sourc(?:er|ers|ing)|people partner|people (?:and|&) culture|human resources|human capital|hcm|hr|hrbp)\b/i;
const contactNoTitle = role => { const t = clean(String(role || '').replace(/[^\p{L}\p{N}\s&/+.-]/gu, ' ')); const W = CFG.contact_title_words || []; return t.split(/\s+/).length >= 3 && W.length > 0 && !W.some(w => hasKw(t, w)); };   // a tagline is a phrase of 3+ words   // 19 Nov 2026
const contactRetail = headline => (CFG.contact_exclude_titles || []).find(w => hasKw(headline, w)) || '';
const contactTeamWhy = (headline, title, track) => {
  const retail = contactRetail(headline);
  if (retail) return `a "${retail}" title is not a hiring contact`;
  if (CONTACT_HR.test(headline) || (CFG.contact_any_team || []).some(w => hasKw(headline, w))) return '';
  const team = roleTeam(title, track); if (!team) return '';
  const theirs = teamsIn(headline);
  if (!theirs.length) return `contact's title names no function in the role's team (${team.replace(/_/g, ' ')})`;
  const ok = [team, ...((CFG.contact_team_ok || {})[team] || [])];
  return theirs.some(t => ok.includes(t)) ? '' : `contact works in ${theirs[0].replace(/_/g, ' ')}, not the role's team (${team.replace(/_/g, ' ')})`;
};
// score-v16: roleText (the role's title and location) naming the contact's region passes too: an AMER contact for a
// "Business Development Representative (Americas)" remote role is the right person.
const contactRegionWhy = (headline, market, label, roleText) => {
  const hits = (CFG.contact_regions || []).filter(([words]) => words.some(w => hasWord(headline, w)));
  if (!hits.length) return '';
  const named = roleText ? (CFG.contact_regions || []).filter(([words]) => words.some(w => hasWord(roleText, w))) : [];
  if (named.length) return hits.some(h => named.includes(h)) ? '' : `contact covers ${hits[0][0][0].toUpperCase()}, the role is for ${named[0][0][0].toUpperCase()}`;
  const want = market === 'Other' ? label : market;
  if (!want || hits.some(([, covers]) => covers.includes(want))) return '';
  return `contact covers ${hits[0][0][0].toUpperCase()}, the role is in ${market === 'Other' ? label : market}`;
};
// score-v16: the employer a LinkedIn search result shows as current: the subtitle's last "· Company" part, "at/@ Company"
// in the title, the title's last part ("Name - Role - Company"), or the snippet's "Experience: Company" (the subtitle, when it
// shows a company, decides alone). A past employer
// named elsewhere on the page does not count ("Chief People Officer · Autobay ... Harbour Homes, 16 years").
const currentEmployers = o => {
  const out = [];
  const sub = String((o && o.subtitle) || '').split('·').map(clean).filter(Boolean);
  if (sub.length >= 2) return [clean(sub[sub.length - 1])];   // the subtitle's company, when shown, decides alone
  const title = String((o && o.title) || '').replace(/\s*[|\-–]\s*linkedin\s*$/i, '');
  const at = title.match(/\s(?:at|@)\s+(.+)$/i); if (at) out.push(at[1]);
  const parts = title.split(/\s+[-–|]\s+/); if (parts.length >= 2) out.push(parts[parts.length - 1]);
  const ex = String((o && o.snippet) || '').match(/Experience:\s*([^·\n]+?)(?:\s*·|\.\s|$)/i); if (ex) out.push(ex[1]);
  return [...new Set(out.map(clean).filter(Boolean))];
};
const companyWords = name => lc(name).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['the', 'and', 'inc', 'ltd', 'llc', 'group', 'company', 'limited', 'plc'].includes(w));
const worksAtNow = (o, company) => { const w = companyWords(company); return !!w.length && currentEmployers(o).some(e => w.every(x => hasWord(e, x))); };
const daysAgo = ms => (CFG.started_ms - ms) / 86400000;
// score-v23: every link of a Holds row: its Job Link and, for a grouped row ("N roles"), the links listed in its Reason
const holdLinks = r => { const own = cellOf(r, 'Job Link'); const m = String(cellOf(r, 'Reason') || '').split(/\bLinks: /)[1] || '';
  return [...new Set([own, ...(m.match(/https?:\/\/\S+/g) || [])].filter(Boolean).map(u => u.replace(/[),.;]+$/, '')))]; };
const holdRow = (company, role, stage, reason, domain, link) => ({ company: company || '', role: role || '', stage, reason, date: CFG.today, domain: domain || '', run_id: CFG.run_id, job_link: link || '' });
// ---- the Excel workbook ----
// Rows read from a table (empty rows dropped), and one cell by column name (any case, trimmed).
const readRows = name => { try { return $(name).all().map(i => i.json || {}).filter(r => Object.values(r).some(v => clean(v) !== '')); } catch (e) { return []; } };
// Links are written as plain URLs (7 Nov 2026): a formula written into an empty table column makes Excel copy it
// into every row. unlink reads the =HYPERLINK cells written before that.
const unlink = v => { const m = String(v == null ? '' : v).match(/^=HYPERLINK\("((?:[^"]|"")*)"/i); return m ? m[1].replace(/""/g, '"') : v; };
// Hunter credit pacing: the free account call at the start of a live run (Hunter Account node).
// budget = floor(credits left / days until the monthly reset); null when the call failed (the caps apply).
const hunterAccount = () => {
  let a = null; try { a = $('Hunter Account').first().json; } catch (e) { return null; }
  const d = a && (a.data || a), cr = d && d.requests && d.requests.credits;
  if (!cr || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.reset_date || ''))) return null;
  const left = Number(cr.remaining != null ? cr.remaining : Number(cr.available) - Number(cr.used));
  if (!Number.isFinite(left)) return null;
  const days = Math.max(1, xlDate(d.reset_date) - xlDate(CFG.today));
  return { left: Math.round(left * 10) / 10, reset: d.reset_date, days, budget: Math.max(0, Math.floor(left / days)) };
};
// Lookups allowed this run: the lower of the cap and what the budget leaves after the Domain Search fallback.
const hunterLookupCap = (acct, cap, domainCredits) => acct ? Math.min(cap, Math.max(0, acct.budget - (domainCredits || 0))) : cap;
// Tier A contact lookups come first. The backup company-wide search (Hunter Domain Search) runs only if at
// least 2 credits of today's budget are left after them. Without the account call, the caps apply.
const HUNTER_BACKUP_MIN = 2;
const hunterBackupPlan = (acct, lookups, H) => {
  const cap = (H && H.daily_cap) || 1, per = Math.max(1, (H && H.limit) || 1);
  if (!acct) return { searches: cap, left_after: null };
  const left_after = Math.max(0, acct.budget - lookups);
  return { searches: left_after >= HUNTER_BACKUP_MIN ? Math.min(cap, Math.floor(left_after / per)) : 0, left_after };
};
// Suppression list and Outreach tab: people the agent does not draft (or look up) again.
const contactFilters = () => {
  const sup = { person: new Set(), email: new Set(), company: new Set(), domain: new Set() };
  for (const r of readRows('Read Suppression')) {
    const t = lc(cellOf(r, 'Type')), v = lc(cellOf(r, 'Value'));
    if (!v) continue;
    if (t === 'person') sup.person.add(handleOf(v) || normName(v));
    else if (t === 'email') sup.email.add(v);
    else if (t === 'company') sup.company.add(normName(v));
    else if (t === 'domain') sup.domain.add(v.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]);
  }
  const contacted = new Map();
  for (const r of readRows('Read Outreach')) {
    const h = handleOf(cellOf(r, 'LinkedIn Profile')) || handleOf(cellOf(r, 'Notes'));
    const label = `already in Outreach (${cellOf(r, 'Name')}, ${cellOf(r, 'Company')}${cellOf(r, 'Date Sent') ? ', sent' : ', not sent yet'})`;
    if (h) contacted.set('h:' + h, label);
    if (cellOf(r, 'Name')) contacted.set('n:' + normName(cellOf(r, 'Name')) + '|' + normName(cellOf(r, 'Company')), label);
  }
  return { sup, contacted };
};
const blockedReason = (c, F) => {
  const h = handleOf(c.linkedin_url), nk = 'n:' + normName(c.contact_name) + '|' + normName(c.company);
  if (F.sup.person.has(h) || F.sup.person.has(normName(c.contact_name))) return 'person on Suppression list';
  if (F.sup.company.has(normName(c.company)) || (c.domain && F.sup.domain.has(c.domain))) return 'company on Suppression list';
  return F.contacted.get('h:' + h) || F.contacted.get(nk) || '';
};
// A company's Sector names a favoured sector (Config favoured_sectors): the matching word, or ''. Hyphens ignored.
const favouredSector = sector => { const t = lc(sector).replace(/-/g, ''); return t ? (CFG.favoured_sectors || []).find(k => hasWord(t, lc(k).replace(/-/g, ''))) || '' : ''; };
// Draft candidates best first (tier, favoured sector, English-only, your Job Links, market, freshness, fit): the
// order Hunter lookups follow. Favoured sector (score-v7) and language preference (score-v6) work within a tier.
// Other (a remote role limited outside your markets) always comes after every role in your markets (score-v10).
const isOther = c => (c.market || c.job_market) === 'Other';
// score-v16: track priority (Config track_priority: GTM, BA, STRAT, PRODUCT, SALES), and SDR/BDR titles (sdr_bdr_words)
const trackRank = t => { const i = (CFG.track_priority || []).indexOf(t); return i < 0 ? 99 : i; };
const sdrTitle = t => (CFG.sdr_bdr_words || []).find(w => hasKw(t, w)) || '';
// score-v17: the last track in track_priority (SALES) comes after every other track, whatever the tier
const lastTrack = t => { const tp = CFG.track_priority || []; return tp.length && t === tp[tp.length - 1] ? 1 : 0; };
// score-v18: a tech or start-up company (Sector in favoured_sectors, Startup = Y, or a dream target) ranks first after tier
const techCo = r => (r.favoured || r.startup || dreamTarget(r.company)) ? 1 : 0;
// score-v18: the tools a posting names (Config tool_tags); more of them ranks first between roles with the same fit
const toolsIn = text => (CFG.tool_tags || []).filter(t => hasKw(String(text || ''), t));
const toolCount = r => (Array.isArray(r.tools) ? r.tools.length : 0);
const repostedOf = r => r.reposted ? 1 : 0;   // score-v23: a role LinkedIn shows as reposted ranks after fresh roles of its tier
const byContactPriority = (a, b) => isOther(a) - isOther(b) || lastTrack(a.track) - lastTrack(b.track) || (a.tier === b.tier ? 0 : a.tier === 'A' ? -1 : 1) || repostedOf(a) - repostedOf(b) || techCo(b) - techCo(a) || trackRank(a.track) - trackRank(b.track) || b.fit_score - a.fit_score || toolCount(b) - toolCount(a) || (b.favoured || 0) - (a.favoured || 0) || (a.lang_pref || 0) - (b.lang_pref || 0) || (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.market_rank - b.market_rank || a.age_days - b.age_days || b.fit_score - a.fit_score || String(a.job_id).localeCompare(String(b.job_id));
// The run's order for Pipeline rows (score-v18): SALES after every other track, then tier (reposted roles last in it, score-v23), tech or start-up company, track
// priority, fit and the number of tools the posting names (score-v17 had no company or tools step); then newest
// posting by day (score-v11), favoured sector (score-v7), English-only (score-v6), your Job Links, market, freshness
const ageDayOf = r => Math.floor(Number.isFinite(Number(r.age_days)) ? Number(r.age_days) : 999);
const byRolePriority = (a, b) => lastTrack(a.track) - lastTrack(b.track) || (a.tier === b.tier ? 0 : a.tier === 'A' ? -1 : 1) || repostedOf(a) - repostedOf(b) || techCo(b) - techCo(a) || trackRank(a.track) - trackRank(b.track)
  || b.fit_score - a.fit_score || toolCount(b) - toolCount(a) || ageDayOf(a) - ageDayOf(b) || (b.favoured || 0) - (a.favoured || 0) || (a.lang_pref || 0) - (b.lang_pref || 0) || (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)
  || a.market_rank - b.market_rank || a.age_days - b.age_days;
// score-v11: the last check before a Pipeline row: the posting date must be within freshness_days of today (your own Job
// Links are exempt). '' = fine, else the reason.
const finalCheckWhy = r => {
  if (r.pinned) return '';
  const d = String(r.posted_date || ''), posted = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) : NaN;
  const today = Date.UTC(Number(CFG.today.slice(0, 4)), Number(CFG.today.slice(5, 7)) - 1, Number(CFG.today.slice(8, 10)));
  return !Number.isFinite(posted) ? 'Date unknown: check yourself (no posting date).' : (today - posted) / 86400000 > CFG.freshness_days ? `Too old (posted ${d}).` : '';
};
// score-v16: SALES cap. Of the run's roles that will become Pipeline rows, at most one in sales_cap.one_in is SALES (at
// least min). The best SALES roles by byRolePriority are kept; your own Job Links always are (and count). Returns the set
// of job links held back ("SALES cap: wait for next run"). Hunter, drafts and Build Run Output all use it, so a held
// role spends no Hunter credit and gets no draft.
const salesCapHeld = companies => {
  const SC = CFG.sales_cap || {}, n = Number(SC.one_in) || 0;
  if (n < 2) return new Set();
  const roles = (companies || []).flatMap(c => c.roles || c.roles_out || []).filter(r => r && r.job_link && !finalCheckWhy(r));
  const sales = roles.filter(r => r.track === 'SALES').sort(byRolePriority), others = roles.length - sales.length;
  const allowed = Math.max(Number(SC.min) || 0, Math.floor(others / (n - 1)));
  const pinned = sales.filter(r => r.pinned).length;
  return new Set(sales.filter(r => !r.pinned).slice(Math.max(0, allowed - pinned)).map(r => r.job_link));
};
// How many Hunter lookups Prioritise will make for these candidates (one per person, best role first).
const plannedLookups = (cands, F, cap) => {
  const people = new Set(); let n = 0;
  for (const c of [...cands].sort(byContactPriority)) {
    const h = handleOf(c.linkedin_url);
    if (people.has(h)) continue;
    people.add(h);
    if (n >= cap) break;
    if (!blockedReason(c, F) && !c.prefilled && CFG.caps.hunter_tiers.includes(c.tier)) n++;
  }
  return n;
};
const cellOf = (r, ...keys) => { for (const k of keys) { const hit = Object.keys(r).find(x => lc(x).trim() === lc(k)); if (hit && clean(r[hit])) return clean(unlink(r[hit])); } return ''; };
// Excel stores dates as days since 30 Dec 1899; raw table values come back as those numbers.
const XL_EPOCH = Date.UTC(1899, 11, 30);
const xlToIso = n => new Date(XL_EPOCH + Math.floor(Number(n)) * 86400000).toISOString().slice(0, 10);   // Excel day number -> 'YYYY-MM-DD'
const toMs = v => {
  if (v == null || v === '') return NaN;
  const s = String(v).trim();
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n > 20000 && n < 80000 ? XL_EPOCH + Math.round(n * 86400000) : (n > 1e11 ? n : NaN);
  }
  const m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/](\d{2}|\d{4})$/);       // 05-Nov-26
  if (m) { const mon = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()); if (mon >= 0 && mon % 3 === 0) return Date.UTC(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), mon / 3, Number(m[1])); }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : NaN;
};
// a date ('2026-11-05', ms, or an Excel number) as the Excel day number written to date columns
const xlDate = v => {
  const s = String(v == null ? '' : v).trim();
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) : toMs(v);
  return Number.isFinite(t) ? Math.round((t - XL_EPOCH) / 86400000) : '';
};
// "YYYY-MM-DD HH:MM" -> Excel date and time (day number + fraction of a day), e.g. the Runs row's start time
const xlDateTime = v => {
  const m = String(v == null ? '' : v).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/);
  return m ? Math.round((xlDate(m[1]) + (Number(m[2]) * 60 + Number(m[3])) / 1440) * 1e6) / 1e6 : xlDate(v);
};
const normName = s => lc(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// 27 Nov 2026 pm: a light run. lightReason (Run Guard): the latest full live Runs row (mode live, not "-light") that finished
// (date + runtime_sec) less than `hours` before `nowXl` (both Excel day numbers with time). lightRun(): the guard's decision.
const lightReason = (runs, nowXl, hours, focus = '') => {
  if (!(hours > 0) || !Number.isFinite(Number(nowXl))) return '';
  let best = null;
  for (const r of runs || []) {
    if (lc(cellOf(r, 'mode', 'Mode')) !== 'live' || /-light$/.test(String(cellOf(r, 'run_id', 'Run ID')))) continue;
    // 2 Dec 2026 (B3): only a full run with the same Market focus makes this run light (changing the focus gives a full run)
    if (focusOf(cellOf(r, 'market_focus')) !== (focus || '')) continue;
    const d = Number(cellOf(r, 'date', 'Date')); if (!Number.isFinite(d) || d <= 0) continue;
    const end = d + (Number(cellOf(r, 'runtime_sec')) || 0) / 86400;
    if (end <= Number(nowXl) && Number(nowXl) - end < hours / 24 && (!best || end > best.end)) best = { end, id: String(cellOf(r, 'run_id', 'Run ID')) };
  }
  if (!best) return '';
  const mins = Math.round((Number(nowXl) - best.end) * 1440), hm = `${Math.floor(mins / 60)} h ${mins % 60} min`;
  return `light run: the full run ${best.id} finished ${hm} ago (under ${hours} h), so alerts, Apify, JSearch, the LinkedIn search, discovery, company research and alumni searches were skipped; inbox, open check and picks ran`;
};
const lightRun = () => { try { return String($('Control Done').first().json.light || ''); } catch (e) { return ''; } };
// 2 Dec 2026 (Part B): Market focus (Dashboard control box, "Market Focus"; or the Run link's &market= for one run). '' = All
// markets. A focused run does every step for that market only; the inbox stays global. runFocus() is the guard's decision.
const FOCUS_MARKETS = ['UAE', 'Saudi Arabia', 'UK', 'Ireland', 'Qatar', 'Oman', 'Netherlands', 'Pakistan', 'Remote'];
const focusOf = v => { const t = lc(clean(v)); if (!t || t === 'all markets' || t === 'all') return ''; return FOCUS_MARKETS.find(m => lc(m) === t) || (t === 'saudi' || t === 'ksa' ? 'Saudi Arabia' : t === 'united kingdom' ? 'UK' : t === 'united arab emirates' ? 'UAE' : ''); };
const runFocus = () => { try { return String($('Control Done').first().json.market_focus || ''); } catch (e) { return ''; } };
const inFocus = market => { const f = runFocus(); return !f || normMarket(market) === f; };
// 2 Dec 2026 (C2): the Daily applications target (Dashboard "Daily Applications Target", 1-30, default daily_picks.target)
const targetOf = v => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 30 ? n : 0; };
const appsTarget = () => { let n = 0; try { n = targetOf($('Control Done').first().json.apps_target); } catch (e) { n = 0; } return n || targetOf((CFG.daily_picks || {}).target) || 15; };
// 2 Dec 2026 (Part G): the evening backlog run (Run link kind=backlog): Target Companies research only
const backlogRun = () => { try { return $('Control Done').first().json.trigger === 'backlog'; } catch (e) { return false; } };
const normRole = s => lc(s).replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// What a posting says about visas and pay (text only; "Unknown" and blank when it says nothing)
const visaOf = text => {
  const t = String(text || '');
  if (/(no|not|unable to|cannot|can't|do not|don't|will not|won't)\s+(offer\s+|provide\s+|support\s+)?(visa\s+)?sponsor|without\s+(the\s+need\s+for\s+)?(visa\s+)?sponsorship|(visa|sponsorship)[^.]{0,30}\b(not|no longer|unable)\b[^.]{0,15}\b(provided|offered|available|possible|supported)|nationals?\s+only/i.test(t)) return 'No';
  if (/(visa|sponsorship)[^.]{0,40}\b(provided|offered|available|included|supported|covered)\b|\bwe (can |will |do )?sponsor\b|\b(employment|work|residence) visa\b[^.]{0,30}\b(provided|included|sponsored)\b/i.test(t)) return 'Yes';
  return 'Unknown';
};
const salaryOf = text => {
  const t = fixText(String(text || '')).replace(/\s+/g, ' ');
  const cur = '(?:AED|SAR|QAR|OMR|BHD|KWD|PKR|INR|USD|EUR|GBP|US\\$|\\$|€|£|Rs\\.?)';
  const num = '\\d[\\d,.]*\\d(?:\\s?[kK])?|\\d(?:\\s?[kK])?';
  const per = '(?:\\s?(?:per|a|an|/)\\s?(?:hour|hr|day|week|month|year|annum|yr|mo|daily|yearly)\\b|\\s?(?:hourly|daily|weekly|monthly|annually|yearly|p\\.?a\\.?|pcm)\\b)?';
  const sep = '\\s?(?:-|to|and)?\\s?';
  // 29 Nov 2026: a period after a trailing code is kept ("\u0024500 USD/month", MR.PHONE PRO), so the low-pay check can read it
  const re = new RegExp(`(${cur}\\s?(?:${num})${per}(?:${sep}${cur}?\\s?(?:${num})${per})?(?:\\s?${cur}${per})?|(?:${num})(?:\\s?(?:-|to)\\s?(?:${num}))?\\s?${cur}${per})`, 'g');
  for (const m of t.matchAll(re)) {
    const around = t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 40);
    if (!/\d{2}/.test(m[0]) || !/salary|compensation|remuneration|\bwage|\bpay\b|package|base|\brate\b|per (hour|day|week|month|year|annum)|hourly|daily|monthly|annual|\bote\b|\/(hr|hour|day|daily|yr|year|month)/i.test(around)) continue;
    // score-v23: a learning, equipment, wellbeing or home-office budget or allowance is not the salary
    const PERK = /\b(learning|development|training|education|equipment|wellbeing|well-being|wellness|home[- ]office|gym|travel|relocation|stipend|allowance|budget|bonus|bonuses|award|awards|referral|prize|voucher|vouchers)\b/i;   // 20 Nov 2026: bonus, award, referral (an Employee of the Month £250)
    if (PERK.test(t.slice(Math.max(0, m.index - 45), m.index).split(/\band\b|[,;]|\.\s/).pop()) ||   // score-v32: only the words of its own clause
        /^\s*(?:per |a )?(?:annual|yearly|monthly|year|month)?\s*(?:personal\s+)?(?:learning|development|training|education|equipment|wellbeing|well-being|wellness|home[- ]office|gym|travel|relocation|stipend|allowance|budget|bonus|award|referral|prize|voucher)\b/i.test(t.slice(m.index + m[0].length, m.index + m[0].length + 40))) continue;
    return clean(m[0]).replace(/[.,\s-]+$/, '').slice(0, 160);
  }
  return '';
};
// score-v32: what a posting's pay says, in one format: "€56,500 per year", "AED 20,000 to 25,000 per month", "€450 to €550 per day".
// Codes and symbols are both read; $, € and £ are written as symbols, every other currency as its code. A "k" the posting used is
// kept; a number is never cut. A missing period is guessed only when the figure leaves no doubt ("(period guessed)"), otherwise
// "(period not stated)". A figure that can't be the salary (a yearly figure under 10,000 in USD, EUR or GBP; a bare figure under
// 100 with no period) is not written as the salary: note says what the posting showed, for Notes.
const PAY_CODES = ['AED', 'SAR', 'QAR', 'OMR', 'BHD', 'KWD', 'PKR', 'INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'EGP', 'JOD'];
const PAY_SYM = [['US\u0024', 'USD'], ['C\u0024', 'CAD'], ['A\u0024', 'AUD'], ['\u0024', 'USD'], ['€', 'EUR'], ['£', 'GBP'], ['₹', 'INR'], ['₨', 'PKR'], ['Rs.', 'PKR'], ['Rs', 'PKR']];
const PAY_SHOW = { USD: '\u0024', EUR: '€', GBP: '£' };
const payPeriod = s => {
  const t = lc(s);
  if (/per[\s-]+hour|an hour|\bhourly\b|\/\s*h(ou)?r\b|\/\s*h\b|\bp\/?h\b/.test(t)) return 'hour';
  if (/per[\s-]+day|a day\b|\bdaily\b|day rate|\/\s*day\b|\bp\/?d\b/.test(t)) return 'day';
  if (/per[\s-]+week|a week\b|\bweekly\b|\/\s*w(ee)?k\b/.test(t)) return 'week';
  if (/per[\s-]+month|a month\b|\bmonthly\b|\/\s*mo(nth)?\b|\bpcm\b|\bp\.m\.|\bmonth\b|\bmo\b/.test(t)) return 'month';
  if (/per[\s-]+(year|annum)|a year\b|\bannual(ly)?\b|\byearly\b|\/\s*(yr|year|annum|a)\b|\bp\.?a\.?(?![a-z])|\byr\b|\byear\b|\bannum\b|\bsalary\b(?=.*\bper[\s-]+year)/.test(t)) return 'year';
  return '';
};
const payNum = (txt, k) => {
  const v = Number(txt.replace(/[,' ](?=\d{3}(\D|$))/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) * (k ? 1000 : 1);
  return Number.isFinite(v) ? v : NaN;
};
const payShow = (txt, k) => {
  if (k) return txt.replace(/[,.]$/, '') + 'k';
  const v = payNum(txt, false), [i, d] = String(Math.round(v * 100) / 100).split('.');
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d ? '.' + (d.length === 1 ? d + '0' : d) : '');
};
const payFmt = (raw, market, postText) => {
  const src = clean(fixText(raw == null ? '' : raw)).replace(/[•|].*$/, '').trim();
  if (!src) return { text: '', note: '' };
  let code = '';
  const cm = src.match(new RegExp(`\\b(${PAY_CODES.join('|')})\\b`));
  if (cm) code = cm[1];
  if (!code) for (const [sym, c] of PAY_SYM) if (/^Rs/.test(sym) ? /\bRs\.?\s?\d/.test(src) : src.includes(sym)) { code = c; break; }
  const amounts = [];
  for (const m of src.matchAll(/(\d{1,3}(?:[,.' ]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?!\d)\s?([kK])?(?![a-zA-Z])/g)) {
    const whole = m[1] + (m[2] ? '.' + m[2] : ''), k = !!m[3];
    const v = payNum(whole, k);
    if (Number.isFinite(v) && v > 0) amounts.push({ v, txt: k ? (m[1] + (m[2] ? '.' + m[2] : '')) : whole, k });
  }
  if (!amounts.length) return { text: '', note: `Pay in the posting: "${src.slice(0, 80)}" (no figure read).` };
  let a = amounts[0], b = amounts.find((x, i) => i > 0 && x.v !== a.v) || null;
  if (b && (b.v < a.v || b.v / a.v > 4)) b = null;   // "€3,500 per month (€42,000 a year)": the first figure and its period
  let period = payPeriod(src), guess = '';
  const cur = code || '', v = a.v;
  if (!period) {
    // 20 Nov 2026: a bare £100-£1,500 is almost always a UK day rate: per day (guessed) when the posting says contract, day or
    // daily anywhere; otherwise not written as the salary (Notes)
    if (cur === 'GBP' && v >= 100 && v <= 1500) {
      if (/\b(contract|contractor|contracting|day rate|daily rate|per day|p\/d|inside ir35|outside ir35|ir35)\b/i.test(`${src} ${postText || ''}`)) { period = 'day'; guess = ' (period guessed)'; }
      else return { text: '', note: `Pay in the posting: "${src.slice(0, 80)}" with no period (probably a day rate); not written as the salary, check the posting.`, currency: cur, min: v, max: v, period: '' };
    }
    else if (['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF'].includes(cur)) { if (v >= 15000) { period = 'year'; guess = ' (period guessed)'; } else if (v >= 1000 && v < 10000) { period = 'month'; guess = ' (period guessed)'; } }
    else if (['AED', 'SAR', 'QAR'].includes(cur)) { if (v >= 2000 && v <= 60000) { period = 'month'; guess = ' (period guessed)'; } else if (v >= 100000) { period = 'year'; guess = ' (period guessed)'; } }
    else if (['OMR', 'BHD', 'KWD', 'JOD'].includes(cur)) { if (v >= 200 && v <= 5000) { period = 'month'; guess = ' (period guessed)'; } else if (v >= 10000) { period = 'year'; guess = ' (period guessed)'; } }
    else if (cur === 'PKR') { if (v >= 20000 && v <= 1500000) { period = 'month'; guess = ' (period guessed)'; } else if (v >= 2000000) { period = 'year'; guess = ' (period guessed)'; } }
  }
  const odd = (period === 'year' && ['USD', 'EUR', 'GBP'].includes(cur) && v < 10000) ? `a yearly figure under 10,000 ${cur}`
    : (!period && v < 100) ? 'a bare figure with no period' : '';
  const sym = PAY_SHOW[cur];
  const one = x => sym ? sym + payShow(x.txt, x.k) : payShow(x.txt, x.k);
  let text = sym ? one(a) + (b ? ' to ' + one(b) : '') : (cur ? cur + ' ' : '') + payShow(a.txt, a.k) + (b ? ' to ' + payShow(b.txt, b.k) : '');
  if (!cur) text += ' (currency not stated)';
  text += period ? ` per ${period}${guess}` : ' (period not stated)';
  if (odd) return { text: '', note: `Pay in the posting looks wrong (${odd}): "${src.slice(0, 80)}"; not written as the salary, check the posting.`, currency: cur, min: a.v, max: b ? b.v : a.v, period };
  return { text, note: '', currency: cur, min: a.v, max: b ? b.v : a.v, period: period || '' };
};
// 29 Nov 2026: a Senior or Manager title whose stated pay is under half the market's usual yearly figure for such a title
// (Config low_pay; a rough check, never written as a figure) gets a Notes line and is never a daily pick. No hold.
const lowPayWhy = (title, salary, market) => {
  const L = CFG.low_pay || {};
  if (L.enabled === false || !clean(salary)) return '';
  const t = lc(expandAbbr(title));
  if (!/\b(senior|sr|lead|principal|head|director|manager|managers)\b/.test(t)) return '';
  const pf = payFmt(salary, market);
  const per = { hour: 2000, day: 220, week: 52, month: 12, year: 1 }[pf.period || ''];
  const rate = (L.usd_per || {})[pf.currency || ''];
  const usual = (L.usual_usd_year || {})[market] != null ? L.usual_usd_year[market] : (L.usual_usd_year || {}).Other;
  if (!per || !rate || !usual || !(pf.max > 0)) return '';
  const yearUsd = pf.max * per * rate;
  return yearUsd < usual * (L.share || 0.5) ? `Check level and pay: ${pf.text || clean(salary)} is under half the usual pay for a senior or manager role in ${market || 'this market'}.` : '';
};
// schema.org baseSalary (MonetaryAmount) as one pay string for payFmt
const ldPay = bs => {
  const x = [].concat(bs || [])[0];
  if (!x || typeof x !== 'object') return '';
  const val = x.value && typeof x.value === 'object' ? x.value : { value: x.value };
  const lo = val.minValue != null ? val.minValue : val.value, hi = val.maxValue;
  if (lo == null || lo === '') return '';
  return clean(`${x.currency || val.currency || ''} ${lo}${hi != null && hi !== '' && hi !== lo ? ' - ' + hi : ''}${val.unitText ? ' per ' + lc(val.unitText) : ''}`);
};
// score-v32: a target whose last careers check failed: the Careers Board text says so (blocked, bot check, 401/403/429, sign-in,
// no job list, reader error), or today's board check could not read its board (failedBoards: lower-case board names) or was blocked
const CAREERS_FAILED = /blocked|blocks the agent|bot check|captcha|refused|sign[ -]?in|http 40[13]|http 429|no job list|reader error|error|timed out|failed/i;
const careersCheckFailed = (r, failedBoards, blockedCos) => {
  const board = clean(cellOf(r, 'Careers Board'));
  if (CAREERS_FAILED.test(board)) return true;
  if (blockedCos && blockedCos.has(normName(cellOf(r, 'Company')))) return true;
  return !!(failedBoards && board && failedBoards.has(lc(board)));
};
// SHA-256 (hex) of a link's token, compared with Config run_link.token_sha256 (Run Guard, Refresh Start)
const sha256 = str => {
  const K = [], H = [];
  let n = 2, f = 0;
  const frac = x => (x - Math.floor(x)) * 4294967296 | 0;
  while (f < 64) { let p = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { p = false; break; } if (p) { if (f < 8) H[f] = frac(Math.pow(n, 1 / 2)); K[f] = frac(Math.pow(n, 1 / 3)); f++; } n++; }
  const bytes = unescape(encodeURIComponent(str)).split('').map(ch => ch.charCodeAt(0));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 255);
  const rotr = (x, r) => (x >>> r) | (x << (32 - r));
  for (let o = 0; o < bytes.length; o += 64) {
    const W = [];
    for (let i = 0; i < 64; i++) {
      if (i < 16) W[i] = (bytes[o + 4 * i] << 24) | (bytes[o + 4 * i + 1] << 16) | (bytes[o + 4 * i + 2] << 8) | bytes[o + 4 * i + 3];
      else { const a = W[i - 15], b = W[i - 2]; W[i] = (W[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + W[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) | 0; }
    }
    let [a, b, c, d, e, g, h2, k] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & g) ^ (~e & h2)) + K[i] + W[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = h2; h2 = g; g = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, g, h2, k].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
  }
  return H.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
};
const ATS_OR_SOCIAL = /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|myworkdayjobs\.com|smartrecruiters\.com|pinpointhq\.com|bamboohr\.com|teamtailor\.com|recruitee\.com|breezy\.hr|jobvite\.com|zohorecruit\.|applytojob\.com|icims\.com|personio\.|linkedin\.com|bayt\.com|indeed\.|glassdoor\.|naukrigulf\.|wellfound\.com)/i;
const isLinkedInJob = u => /linkedin\.com\/(jobs\/view|jobs\/collections|jobs\/search|comm\/jobs)/i.test(u) || /linkedin\.com\/.*currentJobId=\d+/i.test(u);
const linkedInJobId = u => { const m = String(u).match(/currentJobId=(\d{6,})/i) || String(u).match(/jobs\/view\/(?:[^/?#]*?-)?(\d{6,})/i); return m ? m[1] : ''; };
// People named in a posting: linkedin.com/in links, and names after "recruiter:", "reach out to" etc.
const postingContacts = (text, html) => {
  const raw = String(html || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&') + ' ' + String(text || '');
  const handles = [...new Set([...raw.matchAll(/linkedin\.com\/in\/([^/?#"'\s<>)]+)/gi)].map(m => decodeURIComponent(m[1]).toLowerCase()))].slice(0, 3);
  const names = [];
  if (CFG.read_posting_contacts) for (const p of CFG.posting_contact_patterns || []) {
    let re; try { re = new RegExp(p, 'giu'); } catch (e) { continue; }
    for (const m of String(text || '').matchAll(re)) {
      // keep the leading capitalised words only ("Hana Yusuf will be in touch" -> "Hana Yusuf")
      const words = [];
      for (const w of clean(m[1]).split(' ')) { if (/^\p{Lu}/u.test(w)) words.push(w); else break; }
      const n = words.join(' ');
      if (words.length < 2 || words.length > 3 || n.length > 40) continue;
      const ln = lc(n);
      if ((CFG.posting_contact_stopwords || []).some(sw => (' ' + ln + ' ').includes(' ' + sw + ' '))) continue;   // whole words only
      if (!names.includes(n)) names.push(n);
    }
  }
  return { handles, names: names.slice(0, 3) };
};
// A logged-out LinkedIn job page (linkedin.com/jobs/view/<id>): title, company, location, posting age,
// criteria, full description and the "Direct message the job poster" box. Returns null for a sign-in wall.
const titleCase = n => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : n);
const parseLinkedInJob = html => {
  const h = String(html || '');
  const txt = re => { const m = h.match(re); return m ? clean(stripHtml(m[1])) : ''; };
  const title = txt(/class="[^"]*top-card-layout__title[^"]*"[^>]*>([\s\S]*?)<\/h[12]>/i);
  const descHtml = (h.match(/class="show-more-less-html__markup[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1] || '';
  if (!title || !descHtml) return null;
  const company = txt(/class="[^"]*topcard__org-name-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i) || txt(/class="[^"]*topcard__flavor[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const location = txt(/class="topcard__flavor topcard__flavor--bullet"[^>]*>([\s\S]*?)<\/span>/i);
  const ago = txt(/class="[^"]*posted-time-ago__text[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const criteria = {};
  for (const m of h.matchAll(/description__job-criteria-subheader"[^>]*>([\s\S]*?)<\/h3>\s*<span[^>]*>([\s\S]*?)<\/span>/gi)) criteria[clean(stripHtml(m[1]))] = clean(stripHtml(m[2]));
  let poster = null;
  const i = h.indexOf('class="message-the-recruiter"');
  if (i >= 0) {
    const blk = h.slice(i, i + 4000);
    const handle = handleOf((blk.match(/href="([^"]*linkedin\.com\/in\/[^"]+)"/i) || [])[1] || '');
    const name = clean(stripHtml((blk.match(/base-main-card__title[^>]*>([\s\S]*?)<\/h3>/i) || [])[1] || ''));
    const headline = clean(stripHtml((blk.match(/base-main-card__subtitle[^>]*>([\s\S]*?)<\/h4>/i) || [])[1] || ''));
    if (handle && name) poster = { handle, name: titleCase(name), headline };
  }
  const m = lc(ago).match(/(\d+)\s+(minute|hour|day|week|month)s?\s+ago/);
  const posted_ms = m ? CFG.started_ms - Number(m[1]) * { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6 }[m[2]] : null;
  // score-v23: LinkedIn shows "Reposted 2 days ago" for a role it has put up again; the date is the repost's, so the flag goes to Notes
  const reposted = /\breposted\b/i.test(ago);
  return { title, company, location, ago, posted_ms, reposted, criteria, poster, descHtml,
    description: clean([Object.entries(criteria).map(([k, v]) => `${k}: ${v}`).join('. '), stripHtml(descHtml)].join('. ')).slice(0, 6000) };
};
// ---- end helpers ----
// a public job board link -> [ats, slug]
const boardOf = u => {
  let m;
  if ((m = u.match(/greenhouse\.io\/embed\/job_(?:board|app)\?(?:[^#]*&)?for=([a-z0-9_-]+)/i))) return ['greenhouse', m[1]];
  if ((m = u.match(/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)/i))) return ['greenhouse', m[1]];
  if ((m = u.match(/jobs\.(?:eu\.)?lever\.co\/([^/?#]+)/i))) return ['lever', m[1]];
  if ((m = u.match(/jobs\.ashbyhq\.com\/([^/?#]+)/i))) return ['ashby', m[1]];
  if ((m = u.match(/apply\.workable\.com\/([^/?#]+)/i)) && !/^(api|j)$/i.test(m[1])) return ['workable', m[1]];
  if ((m = u.match(/([a-z0-9-]+)\.workable\.com/i)) && !/^(apply|www|jobs)$/i.test(m[1])) return ['workable', m[1]];
  if ((m = u.match(/(?:jobs|careers)\.smartrecruiters\.com\/([^/?#]+)/i))) return ['smartrecruiters', m[1]];
  if ((m = u.match(/(?:^|\/\/|\.)([a-z0-9-]+)\.pinpointhq\.com/i)) && !/^(www|app|api)$/i.test(m[1])) return ['pinpoint', m[1]];
  return null;
};
// Batch B (score-v20): the careers platform behind a page and the board ID its reader needs, from the page's URL (after
// redirects) and its HTML. Returns { platform, board } or null. "own site (JobPosting)" = the page carries schema.org
// JobPosting data; "own site" = no system found.
const PLATFORM_RULES = [
  ['greenhouse', /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i, m => m[1]],
  ['greenhouse', /greenhouse\.io\/embed\/job_(?:board|app)\?(?:[^"'#]*&(?:amp;)?)?for=([a-z0-9_-]+)/i, m => m[1]],
  ['greenhouse', /boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/i, m => m[1]],
  ['lever', /jobs\.(?:eu\.)?lever\.co\/([a-z0-9_.-]+)/i, m => m[1]],
  ['ashby', /jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i, m => m[1]],
  ['workable', /apply\.workable\.com\/(?!api\b|j\b)([a-z0-9_-]+)/i, m => m[1]],
  ['smartrecruiters', /(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/i, m => m[1]],
  ['pinpoint', /\/\/([a-z0-9-]+)\.pinpointhq\.com/i, m => m[1]],
  ['workday', /([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/, m => `${m[1]}.${m[2]}/${m[3]}`],
  ['oracle', /([a-z0-9-]+\.fa\.[a-z0-9-]+\.oraclecloud\d*\.com)\/hcmUI\/CandidateExperience\/[a-z-]+\/sites\/([A-Za-z0-9_]+)/i, m => `${m[1]}|${m[2]}`],
  ['successfactors', /(career\d*\.successfactors\.(?:com|eu))\/career\?(?:[^"'#]*&(?:amp;)?)?company=([A-Za-z0-9_-]+)/i, m => `${m[1]}|${m[2]}`],
  ['icims', /\/\/((?!cookie-policy|static|cdn|assets|www\.)(?:careers-)?[a-z0-9-]+\.icims\.com)/i, m => m[1]],
  ['taleo', /\/\/([a-z0-9-]+\.taleo\.net)\/careersection\/([A-Za-z0-9_-]+)/i, m => `${m[1]}|${m[2]}`],
  ['talentera', /\/\/([a-z0-9-]+\.talentera\.com)/i, m => m[1]],
  ['taleo', /\/\/((?:jobs|careers|career|recruitment)[a-z0-9-]*\.[a-z0-9.-]+)\/careersection\/((?!rest\b|theme\b)[A-Za-z0-9_-]+)\/(?:jobsearch|jobdetail|moresearch)\.ftl/i, m => `${m[1]}|${m[2]}`],   // Taleo on the company's own host
  ['zoho', /\/\/([a-z0-9-]+\.zohorecruit\.(?:com|eu|in|com\.au))/i, m => m[1]],
  ['jazzhr', /\/\/((?!www\.)[a-z0-9-]+)\.applytojob\.com/i, m => m[1]],
  ['avature', /\/\/([a-z0-9.-]+\.avature\.net)/i, m => m[1]],
  ['teamtailor', /\/\/((?!app\.|assets\.|cdn\.|scripts\.|static\.|www\.)[a-z0-9-]+\.teamtailor\.com)/i, m => m[1]],
  ['eightfold', /\/\/((?!app\.|static\.|[a-z0-9-]*sandbox)[a-z0-9-]+\.eightfold\.ai)/i, m => m[1]],
  ['recruitee', /\/\/((?!(?:careers-analytics|app|cdn|assets|static|www)\.)[a-z0-9-]+)\.recruitee\.com/i, m => m[1]],
  ['personio', /\/\/([a-z0-9-]+)\.jobs\.personio\.(?:de|com)/i, m => m[1]],
  ['bamboohr', /\/\/([a-z0-9-]+)\.bamboohr\.com/i, m => m[1]],
  ['breezy', /\/\/([a-z0-9-]+)\.breezy\.hr/i, m => m[1]],
  ['jobvite', /jobs\.jobvite\.com\/([a-z0-9_-]+)/i, m => m[1]],
  ['cornerstone', /\/\/([a-z0-9-]+\.csod\.com)/i, m => m[1]],
  ['amazon', /\/\/(?:www\.)?amazon\.jobs/i, () => 'amazon.jobs']
];
// signs in a page's HTML that a site on the company's own domain runs on a system (the board is that page's host)
const PLATFORM_SIGNS = [
  ['successfactors', /jobs2web|rmkcdn\.successfactors\.com|j2w\.(?:init|apply)|career\d*\.successfactors/i],
  ['phenom', /phenompeople|cdn\.phenom|phApp\.(?:ddo|widgets)|"phenomTrackURL"/i],
  ['avature', /avature/i],
  ['teamtailor', /teamtailor/i],
  ['eightfold', /eightfold\.ai|pcsx-/i],
  ['oracle', /oraclecloud\d*\.com\/hcmUI|CandidateExperience/i],
  ['radancy', /radancy|tbcdn\.talentbrew\.com|talentbrew/i],
  ['recruitee', /careers-analytics\.recruitee\.com|"recruitee/i],
  ['talentera', /talentera|b8cdn\.com\/[^"']*talentera/i],
  ['zoho', /zohorecruit|ZR_CAREERS/i]
];
// the Careers Platform column's words for each platform (score-v20)
const PLATFORM_LABELS = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable', smartrecruiters: 'SmartRecruiters', pinpoint: 'Pinpoint',
  workday: 'Workday', oracle: 'Oracle', successfactors: 'SuccessFactors', phenom: 'Phenom', eightfold: 'Eightfold', icims: 'iCIMS', teamtailor: 'Teamtailor',
  avature: 'Avature', amazon: 'Amazon', radancy: 'Radancy', 'own site (JobPosting)': 'Own site (JobPosting)', taleo: 'Taleo', talentera: 'Talentera',
  recruitee: 'Recruitee', personio: 'Personio', bamboohr: 'BambooHR', breezy: 'Breezy', jobvite: 'Jobvite', zoho: 'Zoho Recruit', jazzhr: 'JazzHR', browser: 'Browser', cornerstone: 'Cornerstone', 'own site': 'Own site' };
const platformLabel = p => PLATFORM_LABELS[p] || p || '';
const hostOfUrl = u => (String(u || '').match(/^https?:\/\/([^/?#:]+)/i) || [])[1] || '';
const careersPlatform = (url, html) => {
  url = String(url || ''); html = String(html || '');
  for (const [platform, re, id] of PLATFORM_RULES) { const m = url.match(re); if (m) return { platform, board: id(m) }; }
  // Oracle Recruiting Cloud behind the company's own page: its host and site number are in the page
  const orc = html.match(/([a-z0-9-]+\.fa\.[a-z0-9-]+\.oraclecloud\d*\.com)/i), cx = html.match(/\b(CX(?:_\d+)?)\b(?=["'\/,&])/);
  if (orc && cx) return { platform: 'oracle', board: `${orc[1]}|${cx[1]}` };
  // Eightfold's careers portal on the company's own host (".../careers?...domain=<company domain>")
  const ef = url.match(/^https?:\/\/([^/]+)\/careers\b.*[?&]domain=([a-z0-9.-]+)/i) || (/eightfold/i.test(html) && url.match(/^https?:\/\/([^/]+)\/careers/i));
  if (ef) return { platform: 'eightfold', board: `${ef[1]}|${ef[2] || ((html.match(/["']domain["']\s*:\s*["']([a-z0-9.-]+\.[a-z]{2,})["']/i) || [])[1] || '')}` };
  // a system's own host named in the page (its job links, iframe or API): the most often named one
  const counts = [];
  for (const [platform, re, id] of PLATFORM_RULES) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'); const ms = [...html.matchAll(g)];
    if (ms.length) counts.push({ platform, board: id(ms[0]), n: ms.length });
  }
  if (counts.length) { counts.sort((a, b) => b.n - a.n); return { platform: counts[0].platform, board: counts[0].board }; }
  for (const [platform, re] of PLATFORM_SIGNS) if (re.test(html)) return { platform, board: hostOfUrl(url) };
  if (/"@type"\s*:\s*"JobPosting"|schema\.org\/JobPosting/i.test(html)) return { platform: 'own site (JobPosting)', board: hostOfUrl(url) };
  return html ? { platform: 'own site', board: hostOfUrl(url) } : null;
};
// score-v10 discovery helpers.
// A link without tracking tags (utm_*, ref, gh_src, source, src, jr_id); other query parts stay.
const cleanLink = u => { const [base, q = ''] = String(u || '').trim().split('?'); const keep = q.split('&').filter(x => x && !/^(utm_[a-z]+|ref|gh_src|source|src|jr_id|lever-source|lever-origin)=/i.test(x)); return base + (keep.length ? '?' + keep.join('&') : ''); };
// 21 Nov 2026: a Google redirect ("google.com/url?q=<link>", "google.com/goto?url=<token>"). The real link when the redirect
// carries one, '' when it is an opaque token (never a posting), null when the link is not a Google redirect.
const googleRedirect = u => {
  const t = String(u || '').trim();
  if (!/^(?:https?:\/\/)?(?:www\.)?google\.[a-z.]+\/(?:url|goto|aclk)\b/i.test(t)) return null;
  for (const k of ['url', 'q', 'u', 'adurl']) {
    const m = t.match(new RegExp('[?&]' + k + '=([^&#]+)', 'i'));
    if (!m) continue;
    let v = m[1]; try { v = decodeURIComponent(v); } catch (e) { }
    if (/^https?:\/\//i.test(v) && !/^https?:\/\/(?:www\.)?google\./i.test(v)) return v;
  }
  return '';
};
// the public front page of a board link ("" if it is not on a known board)
const BOARD_FRONT = { greenhouse: 'https://job-boards.greenhouse.io/', lever: 'https://jobs.lever.co/', ashby: 'https://jobs.ashbyhq.com/', workable: 'https://apply.workable.com/', smartrecruiters: 'https://jobs.smartrecruiters.com/' };
const boardFront = u => { const b = boardOf(String(u || '')); return !b ? '' : b[0] === 'pinpoint' ? `https://${b[1]}.pinpointhq.com` : BOARD_FRONT[b[0]] ? BOARD_FRONT[b[0]] + b[1] : ''; };
// does a company name fit a board's slug? ("Harbour Line Technologies, Inc." fits "joinharbourline"; "Harlingen" does not fit "harbourline")
const slugCore = t => lc(t).replace(/\b(inc|ltd|limited|llc|gmbh|bv|b\.v|plc|co|corp|corporation|group|technologies|technology|holdings|careers|jobs|hq|team|global)\b/g, '').replace(/^(join|work ?at|careers ?at|the)\s*/, '').replace(/[^a-z0-9]+/g, '');
const nameFitsSlug = (name, slug) => { const a = slugCore(name), b = slugCore(String(slug).replace(/^(join|workat|careersat)/i, '')); return !!a && !!b && (a.includes(b) || b.includes(a)); };
const prettySlug = slug => String(slug || '').replace(/^(join)(?=[a-z]{3})/i, '').split(/[-_]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
// score-v23: the company's real name for a board slug, read from the posting's own title or snippet ("Revenue Operations Manager
// - UK at Sigma Computing", "Lingaro - RGM Data Analyst", "Data Analyst at Everway"): a piece that fits the slug wins; '' when none
const nameFromText = (slug, ...texts) => {
  const pieces = [];
  for (const t of texts) {
    const x = clean(String(t || '').replace(/<[^>]+>/g, ' '));
    for (const m of x.matchAll(/(?:\bat|@)\s+([A-Z][\p{L}\p{N}&.'’ -]{1,60}?)(?=\s*(?:[|,;:(\u2013\u2014-]|\.\s|$))/gu)) pieces.push(m[1]);
    for (const part of x.split(/\s+[|\u2013\u2014-]\s+|\s*\|\s*/)) pieces.push(part);
  }
  const core = slugCore(String(slug).replace(/^(join|workat|careersat)/i, ''));
  const fit = pieces.map(p => clean(p).replace(/\s+(careers?|jobs|hiring|application)$/i, '').replace(/[.\s]+$/, ''))
    .filter(p => p.length >= 2 && p.length <= 60 && !/[@]/.test(p) && nameFitsSlug(p, slug) && slugCore(p).length <= core.length + 12);
  fit.sort((a, b) => a.length - b.length);
  return fit[0] || '';
};
// score-v23: the part of a job description worth scoring (responsibilities and requirements, plus a short opening for the
// business context), at most max characters. Sections about the company, benefits, equal opportunity, privacy and how to
// apply are left out. A text with no headings keeps its start, without such a closing section.
const USEFUL_HEADS = {
  role: ["what you'll do", 'what you will do', "what you'll be doing", 'what you will be doing', 'key responsibilities', 'your responsibilities', 'responsibilities',
    'about the role', 'the role', 'role overview', 'in this role', 'your role', 'your impact', 'the opportunity', 'job description', 'duties', 'what the job involves', 'day to day', 'day-to-day'],
  req: ['minimum qualifications', 'basic qualifications', 'preferred qualifications', 'qualifications', 'requirements', "what you'll bring", 'what you will bring',
    "what we're looking for", 'what we are looking for', 'about you', 'who you are', 'skills and experience', 'experience required', 'must have', 'must-have', 'nice to have',
    "you'll need", 'what you need', 'you have', 'your profile', 'your background', 'ideal candidate'],
  skip: ['about us', 'about the company', 'who we are', 'our mission', 'why join', "why you'll love", 'why work', 'benefits', 'perks', 'what we offer', 'we offer',
    'equal opportunit', 'equal employment', 'diversity', 'inclusion', 'privacy notice', 'privacy policy', 'how to apply', 'our values', 'life at', 'compensation and benefits',
    'total rewards', 'reasonable adjustment', 'accommodation', 'recruitment fraud', 'disclaimer', 'about ']
};
const usefulText = (desc, max) => {
  const t = String(desc || '').replace(/\r/g, ''), cap = max || 6000;
  const marks = [];
  for (const [kind, list] of Object.entries(USEFUL_HEADS)) for (const h of list) {
    const re = new RegExp('(^|[\\n.!?•:;|]\\s*|\\s{2,})(' + esc(h).replace(/'/g, "['\u2019]?").replace(/ /g, '\\s+') + ')(?=[\\s:,-]|$)', 'gi');
    for (const m of t.matchAll(re)) marks.push({ at: m.index + m[1].length, kind, len: m[2].length });
  }
  marks.sort((a, b) => a.at - b.at || b.len - a.len);
  const heads = marks.filter((m, i) => !i || m.at >= marks[i - 1].at + marks[i - 1].len);
  if (!heads.some(h => h.kind !== 'skip')) {
    const end = heads.find(h => h.kind === 'skip' && h.at > 400);
    return clean(t.slice(0, end ? end.at : t.length)).slice(0, cap);
  }
  const parts = [clean(t.slice(0, Math.min(heads[0].at, 500)))];
  heads.forEach((h, i) => { if (h.kind !== 'skip') parts.push(clean(t.slice(h.at, i + 1 < heads.length ? heads[i + 1].at : t.length))); });
  return parts.filter(Boolean).join('\n').slice(0, cap);
};
// Sector from a description (Config sector_words): the label with the most hits, "agent: check" added
// score-v11: no label word found = the company's own words ("Acme Legal is a legal technology company that...") when the text has them
// C3: the opening (about the company, usually) decides first; the whole text counts only with two or more words of one label
// (a job text that mentions "AI" once is not an AI company), and the company's own words come from the opening only
const sectorOf = text => {
  const best = (t, min) => { let b = '', n = 0; for (const [label, words] of CFG.sector_words || []) { const k = words.filter(w => hasWord(t, w)).length; if (k > n) { b = label; n = k; } } return n >= min ? b : ''; };
  const head = lc(String(text || '').slice(0, 800));
  const hit = best(head, 1) || best(lc(text), 2);
  if (hit) return `${hit} (agent: check)`;
  const m = String(text || '').slice(0, 800).match(/\b(?:is|are)\s+(?:a|an)\s+((?:[\w&'’-]+\s+){0,5}?(?:company|platform|provider|startup|start-up|firm|marketplace|app|software|agency|bank|lender|network))\b/i);
  if (m) { const ph = clean(m[1]).replace(/^(leading|fast-growing|fast growing|global|innovative|venture-backed|well-funded)\s+/i, ''); return ph[0].toUpperCase() + ph.slice(1) + ' (agent: check)'; }
  return 'Unknown (agent: check)';
};
// a single job on a public board -> [ats, job id] (null for a board's front page or any other link)
const boardPostingId = u => {
  let m;
  u = String(u || '');
  if ((m = u.match(/greenhouse\.io\/[a-z0-9_-]+\/jobs\/(\d+)/i)) || (m = u.match(/[?&](?:gh_jid|token)=(\d+)/i))) return ['greenhouse', m[1]];
  if ((m = u.match(/lever\.co\/[^/?#]+\/([0-9a-f-]{20,})/i))) return ['lever', m[1].toLowerCase()];
  if ((m = u.match(/ashbyhq\.com\/[^/?#]+\/([0-9a-f-]{20,})/i))) return ['ashby', m[1].toLowerCase()];
  if ((m = u.match(/workable\.com\/(?:[^/?#]+\/)?j\/([A-Z0-9]+)/i))) return ['workable', m[1].toLowerCase()];
  if ((m = u.match(/smartrecruiters\.com\/[^/?#]+\/(\d{6,})/i))) return ['smartrecruiters', m[1]];
  if ((m = u.match(/pinpointhq\.com\/(?:[a-z]{2}\/)?postings\/([0-9a-f-]{20,})/i))) return ['pinpoint', m[1].toLowerCase()];
  return null;
};
// --- Scoring decided in code (score-v4; tracks, no-years seniority and languages score-v6). The model still returns points for every criterion (the reply is
// schema-checked), but track_match and seniority_fit are replaced by these rules; the model's points stand
// for skills_overlap and domain_relevance.
// Track: a keyword from a track's Config list in the title, or failing that in the first 300 characters of
// the description. The company's own tracks are tried first, then the others. null = no track matches.
// --- Languages (score-v6). A clause (a sentence, or part of one split at a comma, "but" or "while") that names
// a language you don't speak: "preferred", "a plus", "nice to have" and the like = preferred; otherwise
// "required", "must", "fluent", "native", "speaker" and the like = required. A bare mention ("Arabic-speaking
// markets") is neither.
const LANG_PREFER = /\b(prefer(red|able|ably)?|a plus|plus\b|an? (big |real |strong )?advantage|advantageous|nice[- ]to[- ]have|desirable|bonus|beneficial|ideally|an asset|welcome)/i;
const LANG_REQUIRE = /\b(required?|requirement|must|mandatory|essential|necessary|fluen(t|cy)|native|proficien(t|cy)|bilingual|business[- ]level|written and (verbal|spoken)|spoken and written|speak(s|er|ers)?|command of)\b/i;
const languagesIn = text => (CFG.languages_watch || []).filter(L => !(CFG.languages_spoken || []).some(s => lc(s) === lc(L)) && hasWord(text, L));
// the words around a match (about 120 characters, cut at word boundaries), so a hold quotes what gives its reason
const quoteAround = (text, at, len) => {
  const t = String(text || ''); if (at < 0) return clean(t).slice(0, 120);
  let a = Math.max(0, at - 60), b = Math.min(t.length, at + (len || 0) + 60);
  while (a > 0 && /\S/.test(t[a - 1])) a--; while (b < t.length && /\S/.test(t[b])) b++;
  return (a > 0 ? '...' : '') + clean(t.slice(a, b)) + (b < t.length ? '...' : '');
};
const languageCheck = text => {
  const required = [], preferred = [];
  for (const cl of String(text || '').split(/[.;\n•!?()]+|,\s+|\s+but\s+|\s+while\s+|\s+whereas\s+|\s+however\s+/i)) {
    for (const L of languagesIn(cl)) {
      const bare = new RegExp(esc(L) + '[- ]speaking\\s+(market|countr|region|customer|client|audience|world|user)', 'i').test(cl) && !/\b(required?|must|fluen|native)/i.test(cl);
      // the quote spans the language and the word that makes it required or preferred (score-v10)
      const li = lc(cl).search(new RegExp('(^|[^a-z])' + esc(lc(L)))), wi = cl.search(LANG_PREFER.test(cl) ? LANG_PREFER : LANG_REQUIRE);
      const from = wi >= 0 ? Math.min(li, wi) : li, to = Math.max(li + L.length + 1, wi >= 0 ? wi + 12 : 0);
      const quote = quoteAround(cl, from, Math.min(to - from, 160)), list = LANG_PREFER.test(cl) ? preferred : (!bare && LANG_REQUIRE.test(cl) ? required : null);
      if (list && !list.some(x => x.language === L)) list.push({ language: L, quote });
    }
  }
  // C3: a requirement written in the language itself (Config languages_native): "Je spreekt en schrijft vloeiend Nederlands"
  for (const [L, N] of Object.entries(CFG.languages_native || {})) {
    if ((CFG.languages_spoken || []).some(s => lc(s) === lc(L)) || required.some(x => x.language === L)) continue;
    for (const cl of String(text || '').split(/[.;\n•!?()]+/)) {
      const nameAt = (N.names || []).map(n => lc(cl).search(new RegExp('(^|[^\\p{L}])' + esc(lc(n)) + '($|[^\\p{L}])', 'u'))).filter(i => i >= 0)[0];
      if (nameAt == null) continue;
      const has = ws => (ws || []).some(w => new RegExp('(^|[^\\p{L}])' + esc(lc(w)) + '($|[^\\p{L}])', 'u').test(lc(cl)));
      const quote = quoteAround(cl, nameAt, 12);
      if (has(N.prefer)) { if (!preferred.some(x => x.language === L)) preferred.push({ language: L, quote }); continue; }
      if (has(N.require)) { required.push({ language: L, quote }); break; }
    }
  }
  // score-v30: a posting written in a language you don't speak (languages_written): that language is required
  const W = CFG.languages_written || {}, toks = lc(text).split(/[^\p{L}]+/u).filter(Boolean);
  if (toks.length) {
    const cnt = ws => { const set = new Set((ws || []).map(lc)); return toks.filter(t => set.has(t)).length; };
    const en = cnt(W.english);
    for (const L of Object.keys(W).filter(k => Array.isArray(W[k]) && k !== 'english')) {
      if ((CFG.languages_spoken || []).some(x => lc(x) === lc(L)) || required.some(x => x.language === L)) continue;
      const n = cnt(W[L]);
      if (n >= Number(W.min_hits || 12) && n >= Number(W.ratio || 2) * en) { required.push({ language: L, quote: `the posting is written in ${L}: ${quoteAround(text, 0, 60)}` }); break; }
    }
  }
  return { required, preferred: preferred.filter(p => !required.some(r => r.language === p.language)) };
};
const langNote = langs => langs.length ? `${langs.join(' and ')} preferred, not required.` : '';
// the track whose master CV a role uses for CV Version: its own, or another's by a word in the title (a product
// analyst uses BA's: cv_master_by_title). 11 Nov 2026: every track has its own master.
const cvMaster = (t, title) => {
  const byTitle = (CFG.cv_master_by_title || {})[t] || {};
  const hit = title ? Object.keys(byTitle).find(k => hasKw(title, k)) : '';
  return hit ? byTitle[hit] : t;
};
// a title with an excluded word (whole words: "intern" does not drop "International Sales Executive"), unless it
// also has an exception (an APM programme is kept: exclude_title_exceptions)
const excludedTitle = title => (CFG.exclude_title_exceptions || []).some(k => hasKw(title, k)) ? '' : (CFG.exclude_title_keywords || []).find(k => hasKw(title, k))
  || ((hasKw(title, 'engineer') || hasKw(title, 'engineers')) && !(CFG.engineer_titles_ok || []).some(k => hasKw(title, k)) ? 'engineer' : '');
// score-v23: a job aggregator or staffing feed named as the company (discovery.aggregators): not an employer
const isAggregator = name => { const n = normName(name); return !!n && ((CFG.discovery || {}).aggregators || []).some(a => n === normName(a) || n.startsWith(normName(a) + ' ')); };
// score-v23: the Target Companies name a source's company name stands for: company_aliases, or a target's name plus a place
// or region word ("BDO UK" = BDO). names: the Target Companies names. Returns the target name, or the name as given.
const aliasOf = (name, names) => {
  const n = normName(name); if (!n) return name;
  const al = Object.entries(CFG.company_aliases || {}).find(([a]) => normName(a) === n);
  if (al) return al[1];
  const list = names || [];
  if (list.some(t => normName(t) === n)) return list.find(t => normName(t) === n);
  const words = (CFG.company_place_words || []).map(normName);
  let cut = n.replace(/\([^)]*\)/g, ' ').trim();
  for (let i = 0; i < 3; i++) { const w = words.find(x => cut.endsWith(' ' + x)); if (!w) break; cut = cut.slice(0, -w.length - 1).trim(); }
  const hit = cut && cut !== n ? list.find(t => normName(t) === cut) : null;
  return hit || name;
};
// the track keyword in a title, trying tracks in this order ('' when none)
const firstTrack = title => { const f = (CFG.title_track_first || []).find(([k]) => hasKw(title, k)); return f ? f[1] : ''; };
// score-v18: at a consulting company (Sector), a plain consultant / analyst / associate title gets a track from its words
const consultingSector = sector => ((CFG.consulting_titles || {}).sector_words || []).some(w => hasKw(sector || '', w));
const consultingSkip = (title, sector) => consultingSector(sector) && (CFG.consulting_skip_words || []).some(w => hasKw(title, w));
const consultingTrack = (title, sector) => {
  const K = CFG.consulting_titles || {};
  if (!consultingSector(sector) || !(K.titles || []).some(w => hasKw(title, w)) || (K.not_words || []).some(w => hasKw(title, w))) return '';
  return ((K.by_words || []).find(([, ws]) => ws.some(w => hasKw(title, w))) || [K.otherwise || 'STRAT'])[0];
};
// score-v19: a "product" title that matches GTM only through the AI words (gtm_ai_words) is not GTM
const aiOnlyGtm = title => hasKw(title, 'product') && !(CFG.tracks.GTM || []).some(w => !(CFG.gtm_ai_words || []).includes(w) && hasKw(title, w));
const trackWord = (t, title) => t === 'GTM' && aiOnlyGtm(title) ? '' : (CFG.tracks[t] || []).find(k => hasKw(title, k)) || '';
// 18 Nov 2026: a SALES first-track title (Account Executive) is SALES or nothing: never another track through its other words
const titleTrack = (title, tracks, sector) => { if (consultingSkip(title, sector)) return ''; const f = firstTrack(title);
  if (f && (tracks || []).includes(f)) return f; if (f === 'SALES') return '';
  return matchOrder(tracks).find(t => trackWord(t, title)) || consultingTrack(title, sector) || ''; };
// a senior title held before scoring (Config senior_holds, score-v8): the reason, or ''. Only for a track the company
// is checked for; associate, junior and analyst product titles are never held.
const seniorHold = (title, tracks) => {
  if ((CFG.junior_product_titles || []).some(k => hasKw(title, k))) return '';
  const h = (CFG.senior_holds || []).find(x => (tracks || []).includes(x.track) && x.subjects.some(k => hasKw(title, k)) && x.words.some(w => hasKw(title, w)));
  return h ? h.reason : '';
};
// C3: a recruitment agency's posting (the employer is not named): the company's name (a known agency, or agency words), the
// text ("our client is", "on behalf of our client") or a title that names a client ("... at VC backed Fashion Tech scaleup").
// Returns the reason ('' when none). UK: held ("Recruitment agency: employer unknown"); elsewhere Tier B at most with a note.
const agencyWhy = (company, title, text) => {
  const A = CFG.agencies || {}, n = normName(company);
  if (n && (A.names || []).some(a => n === normName(a) || n.startsWith(normName(a) + ' '))) return `${company} is a recruitment agency`;
  // 28 Nov 2026: Visa the payments company (alone, or with only company or place words: "Visa Europe Ltd") is never an agency
  const AG_CO_WORDS = /^(?:inc|ltd|limited|llc|plc|corp|corporation|company|co|group|holdings|international|worldwide|global|europe|uk|emea|mena|middle east|ireland|netherlands|uae|services|technology|technologies|\s)*$/;
  const notAg = n && (A.not_names || []).some(a => { const k = normName(a); return n === k || (n.startsWith(k + ' ') && AG_CO_WORDS.test(n.slice(k.length + 1))); });
  const w = notAg ? '' : (A.name_words || []).find(x => hasKw(company || '', x));
  if (w) return `"${w}" in the company name`;
  for (const pt of A.name_patterns || []) { const m = String(company || '').match(new RegExp(pt, 'i')); if (m) return `"${clean(m[0]).slice(0, 40)}" in the company name`; }
  for (const pt of A.title_patterns || []) { const m = String(title || '').match(new RegExp(pt, 'i')); if (m) return `the title names a client ("${clean(m[0]).slice(0, 60)}")`; }
  for (const pt of A.text_patterns || []) { const m = String(text || '').match(new RegExp(pt, 'i')); if (m) return `the posting says "${clean(m[0]).slice(0, 60)}"`; }
  return '';
};
// 27 Nov 2026: the posting's own text introduces another employer ("Veremark is a remote-first HR tech scale-up ..." under the
// company TALENTMATE): an agency or job-board posting. Returns that employer's name ('' when none). The name must appear at least
// twice in the text and share no word with the company field. Score Gates keeps such a role at Tier B at most, with a note.
const OTHER_EMP_SKIP = new Set(['company', 'description', 'about', 'us', 'the', 'job', 'overview', 'who', 'we', 'are', 'role', 'this', 'our', 'it', 'he', 'she', 'they', 'you', 'your', 'summary', 'position', 'opportunity', 'team', 'client', 'here', 'there', 'what', 'why', 'join']);
const otherEmployer = (company, text) => {
  const t = String(text || '').slice(0, 4000), co = normName(company || '');
  if (!co || !t) return '';
  const re = /(?:^|[.!?:]\s+|\s)((?:[A-Z][A-Za-z0-9&'.-]*\s+){0,4}[A-Z][A-Za-z0-9&'.-]*)\s+is\s+(?:a|an)\s+(?:[\w&-]+\s+){0,7}?(?:company|scale-?up|start-?up|business|firm|platform|provider|leader|organisation|organization|brand|group|marketplace|fintech|consultancy|bank|retailer|manufacturer|developer|agency)\b/g;
  let m;
  while ((m = re.exec(t))) {
    const words = m[1].split(/\s+/);
    while (words.length && OTHER_EMP_SKIP.has(words[0].toLowerCase().replace(/[^a-z]/g, ''))) words.shift();
    const name = words.join(' ').replace(/[.'-]+$/, ''), n = normName(name);
    if (!n || n.length < 3 || OTHER_EMP_SKIP.has(n)) continue;
    const cw = new Set(co.split(' ').filter(w => w.length > 2)), nw = n.split(' ').filter(w => w.length > 2);
    if (n === co || co.includes(n) || n.includes(co) || nw.some(w => cw.has(w)) || n.replace(/ /g, '') === co.replace(/ /g, '')) return '';
    const times = (t.match(new RegExp('\\b' + name.replace(/[.*+?^\u0024{}()|[\]\\]/g, c => '\\' + c) + '\\b', 'g')) || []).length;
    if (times >= 2) return name;
  }
  return '';
};
// C3: at a consulting target, a plain Manager title with no years stated: a level that usually asks 5+ years
const consultingManager = (title, sector, text) => consultingSector(sector) && /\bmanagers?\b/i.test(expandAbbr(title)) && !isSalesTitle(lc(title)) && !/\bproduct manager\b/i.test(expandAbbr(title))
  && !(yearsIn(text || '').n > 0) ? 'Manager level: usually 5+ years.' : '';
// one active role per company (score-v8): a Pipeline row whose Status is not closed is active
const isActiveStatus = st => !(CFG.closed_statuses || []).some(x => lc(x) === lc(clean(st)));
const dreamTarget = company => { const n = normName(String(company || '').replace(/\([^)]*\)/g, ' ')); return !!n && (CFG.dream_targets || []).some(d => normName(String(d).replace(/\([^)]*\)/g, ' ')) === n); };
const activeLimit = company => dreamTarget(company) ? (CFG.dream_active_roles || 2) : (CFG.active_roles_per_company || 1);
const activeReason = (company, ids) => `Another role at ${company} is active (Pipeline ID ${ids.join(' and ')}).`;
// tracks in matching order: a title that fits two tracks goes to the more specific one where it is checked
// (Product Analyst is PRODUCT where PRODUCT is checked, BA elsewhere)
const matchOrder = tracks => [...(tracks || []).filter(t => t === 'PRODUCT'), ...(tracks || []).filter(t => t !== 'PRODUCT')];
// a Google result that is a search or listing page ("Jobs at <company>", "Careers", "6 vacancies"), not one posting
const listingPage = (title, link) => (CFG.listing_page_patterns || []).some(p => new RegExp(p, 'i').test(String(title || '')))
  || (!(CFG.listing_link_job_id && new RegExp(CFG.listing_link_job_id, 'i').test(String(link || '')))
      && (CFG.listing_link_patterns || []).some(p => new RegExp(p, 'i').test(String(link || ''))));
// the tracks a Track Fit cell stands for: Multiple or empty = every track; GTM also brings SALES (track_fit_adds)
const tracksForFit = fit => {
  const f = String(fit || '').toUpperCase();
  const base = f === 'MULTIPLE' ? [] : f.split(/[\/;,|&+ ]+/).map(x => x.trim()).filter(t => CFG.tracks[t]);
  if (!base.length) return Object.keys(CFG.tracks);
  const adds = CFG.track_fit_adds || {};
  return [...new Set(base.flatMap(t => [t, ...(adds[t] || [])]))].filter(t => CFG.tracks[t]);
};
const trackFromText = (title, description, prefer, sector) => {
  const order = [...matchOrder(prefer || []).filter(t => CFG.tracks[t]), ...Object.keys(CFG.tracks).filter(t => !(prefer || []).includes(t))];
  const first = firstTrack(title);
  if (first && CFG.tracks[first]) return { track: first, keyword: (CFG.title_track_first.find(([k, t]) => t === first && hasKw(title, k)) || [])[0], from: 'title' };
  for (const t of order) { const k = trackWord(t, title); if (k) return { track: t, keyword: k, from: 'title' }; }
  const ct = consultingTrack(title, sector);
  if (ct) return { track: ct, keyword: 'consulting title', from: 'title' };
  for (const t of order) { const k = CFG.tracks[t].find(w => hasKw(String(description || '').slice(0, 300), w)); if (k) return { track: t, keyword: k, from: 'description' }; }
  return null;
};
// Years asked for: the smallest "years" the model reported as an eligibility flag, or failing that the years the
// description asks for (yearsIn). NaN when none is stated.
const yearsAsked = (flags, description) => {
  const fromFlags = (Array.isArray(flags) ? flags : []).filter(f => f && typeof f === 'object' && lc(f.type) === 'years' && Number(f.years) >= 0 && Number.isInteger(Number(f.years))).map(f => Number(f.years));
  if (fromFlags.length) return Math.min(...fromFlags);
  // score-v11: the same reading as the filter's hold (yearsIn: the largest minimum, however it is worded)
  const y = yearsIn(description);
  return y.quote ? y.n : NaN;
};
// Seniority (score-v6, score-v7). Years stated: within max_years_required = full points, more = zero (and held).
// No years stated: a senior title (senior, lead, principal, head, director and the like) gets senior_no_years points
// with a note to check the level, and reaches Tier B at most (cap_b); an associate or junior product title, or a
// non-senior title (analyst, associate, executive, specialist, representative, or any SALES title), gets full points
// with "Years not stated"; a plain product manager title gets product_no_years points with its own note; another
// manager title outside SALES counts as senior (no Tier B cap); a title with no level word gets zero.
const SENIOR_TITLE = /\b(senior|sr|lead|principal|staff|head|director|vp|chief)\b/;
const isSalesTitle = title => (CFG.tracks.SALES || []).some(k => hasKw(title, k));
const JUNIOR_PRODUCT = /\b(associate product manager|apm|junior product manager|product associate|product analyst)\b/;
const seniorityPoints = (title, years, max) => {
  const t = lc(expandAbbr(title)), sales = isSalesTitle(t);
  const pts = (k, d) => Math.min(max, CFG[k] != null ? CFG[k] : d);
  if (Number.isFinite(years)) return years <= CFG.max_years_required ? { points: max, why: `asks ${years}+ years` } : { points: 0, why: `asks ${years}+ years (more than ${CFG.max_years_required})` };
  if (SENIOR_TITLE.test(t)) return { points: pts('senior_no_years_points', 10), why: 'senior title, no years stated', note: 'Senior title, years not stated: check the level.', cap_b: true };
  if (JUNIOR_PRODUCT.test(t)) return { points: max, why: 'junior product title, no years stated', note: 'Years not stated.' };
  if (/\bproduct manager\b/.test(t)) return { points: pts('product_no_years_points', 10), why: 'product manager title, no years stated', note: 'Product title, years not stated: check the level.' };
  // C3: a manager title (not SALES, not product manager) with no years stated reaches Tier B at most, like a senior title
  if (!sales && /\bmanager\b/.test(t)) return { points: pts('senior_no_years_points', 10), why: 'manager title, no years stated', note: 'Manager title, years not stated: check the level.', cap_b: true };
  if (sales || /\b(analyst|associate|executive|specialist|representative|junior)\b/.test(t)) return { points: max, why: `${sales ? 'sales' : 'non-senior'} title, no years stated`, note: 'Years not stated.' };
  return { points: 0, why: 'no title level or years stated' };
};
// C3: the role's title as a draft says it: no brackets, salary, "at <client>" or internal codes, and at most about 50
// characters ("GTM Retention at VC backed ... (£45-55k base)" -> "GTM Retention"; "MEIAT - V.I.E. - Business Analyst" ->
// "Business Analyst"; "Change Business Analyst.CXC - Lean Practice.41.Client ..." -> "Change Business Analyst")
const shortRole = title => {
  let t = clean(title).replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' ');
  t = t.replace(/(?:[£$€]|\b(?:aed|sar|qar|usd|gbp|eur)\s?)\s?\d[\d,.]*\s*[kK]?(?:\s*[-–to]+\s*[£$€]?\d[\d,.]*\s*[kK]?)?(?:\s*(?:base|ote|p\.?a\.?|per annum|salary))*/gi, ' ');
  t = t.replace(/\s+(?:at|@|for)\s+(?:a|an|the)?\s*(?:vc|pe|series|fast|leading|global|growing|well|high|award|top|fintech|saas|tech|b2b|scale|start|client|our)\b.*$/i, '');
  t = t.replace(/\.(?=[A-Za-z0-9])[^\s]*.*$/, m => /^\.[A-Z](?:\.[A-Z])+\.?(?:\s|$)/.test(m) ? m : '');   // ".CXC - ..." internal codes (V.I.E. stays)
  t = t.replace(/\s*(?:\+|\bplus\b)?\s*\b(?:ote|bonus|commission|benefits|equity)\b.*$/i, '');
  t = clean(t.replace(/\s{2,}/g, ' ').replace(/[\s,;:|/+–-]+$/, ''));
  const parts = t.split(/\s+[-–|/]\s+|,\s+/).map(clean).filter(Boolean);
  if (parts.length > 1) {
    const kws = Object.values(CFG.tracks || {}).flat();
    const onTrack = parts.find(x => kws.some(k => hasKw(x, k)));
    if (onTrack && (t.length > 50 || !kws.some(k => hasKw(parts[0], k)))) t = onTrack;
  }
  if (t.length > 50) t = parts[0] || t.slice(0, 50).replace(/\s+\S*$/, '');
  return t || clean(title);
};
// --- Drafts built from the template when the model's stay over the limit (after the shortening requests).
// The personal line is the model's second sentence (about the role or team) when the note has at least three
// sentences and that one holds no number; it is dropped first when the note would not fit.
const personalLine = note => {
  const parts = (clean(note).match(/[^.!?]+[.!?]+/g) || []).map(clean);
  const line = parts.length >= 3 ? parts[1] : '';
  return line && !/\d|\[|\]/.test(line) && line.length <= 160 ? line : '';
};
// Every number in a text, as values: digits ("2,000+" is 2000, "83%" is 83) and numbers written as words
// ("three" is 3, "two thousand" is 2000; one to twenty, hundred, thousand). Used to check that a proof point
// only uses numbers from the profile.
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, hundred: 100, thousand: 1000 };
const numbersIn = text => {
  const t = String(text == null ? '' : text);
  const out = (t.match(/\d[\d,.]*\d|\d/g) || []).map(x => Number(x.replace(/,/g, '').replace(/\.$/, '')));
  const words = Object.keys(NUM_WORDS).join('|');
  for (const run of lc(t).match(new RegExp(`\\b(?:${words})(?:[\\s-]+(?:and[\\s-]+)?(?:${words}))*\\b`, 'g')) || []) {
    let total = 0, cur = 0;
    for (const w of run.split(/[\s-]+/).filter(w => w !== 'and')) {
      const v = NUM_WORDS[w];
      if (v === 100) cur = (cur || 1) * 100;
      else if (v === 1000) { total += (cur || 1) * 1000; cur = 0; }
      else cur += v;
    }
    out.push(total + cur);
  }
  return out;
};
// The numbers in a text that are not in the profile (an empty list when all are).
const numbersNotIn = (text, profile) => { const have = new Set(numbersIn(profile)); return [...new Set(numbersIn(text))].filter(n => !have.has(n)); };
// outreach-v7: the profile a draft may use. Relocation is mentioned only for a role in relocation_markets; for any other
// market the profile's relocation words are left out (a Netherlands recruiter never reads "open to relocating to the UAE").
const relocates = market => (CFG.relocation_markets || []).includes(market);
const profileFor = market => relocates(market) ? String(CFG.profile) : String(CFG.profile).split('\n').map(line => line
  .replace(/;?\s*(?:and\s+)?(?:I am |I'm )?(?:open|willing|happy|able) to relocat[^.;]*?(?:,\s*or\s+(working remotely|work remotely))?(?=[.;]|$)/gi, (m, remote) => remote ? `; open to ${remote}` : '')
  .replace(/^\s*;\s*/, '').replace(/\s*;\s*\./g, '.')).join('\n');
const marketPhrase = market => (CFG.market_phrases || {})[market] || market;
const proofFor = track => { const pp = CFG.fallback_proof || {}; return clean(pp[track] || pp[(CFG.proof_track || {})[track]] || pp.BA || Object.values(pp)[0] || ''); };
// Always within max: with the personal line, then without it, then without the proof point, then with a shortened title.
// outreach-v12: the opener names the company ("... role at Mirage Pay.") when one is given.
const templateNote = ({ first, role, company, personal, proof, ask, max }) => {
  const at = clean(company) ? ` at ${clean(company)}` : '';
  const opener = r => `Hi ${first}, I applied for the ${r} role${at}.`;
  const join = parts => parts.filter(Boolean).join(' ');
  for (const parts of [[opener(role), personal, proof, ask], [opener(role), proof, ask], [opener(role), ask]]) { const t = join(parts); if (t.length <= max) return t; }
  const room = max - join([opener(''), ask]).length - 3;
  const t = join([opener(room > 0 ? clean(role).slice(0, room).trim() + '...' : '...'), ask]);
  return t.length <= max ? t : t.slice(0, max);
};
const templateInMail = ({ first, role, company, personal, proof, ask, sender, subjMax, bodyMax }) => {
  const at = clean(company) ? ` at ${clean(company)}` : '';
  const subject = `${role} role${at}`.slice(0, subjMax);
  const full = `Hi ${first},\n\n${[`I applied for the ${role} role${at}.`, personal, proof].filter(Boolean).join(' ')}\n\n${ask}\n\n${sender}`;
  const body = full.length <= bodyMax ? full : `Hi ${first},\n\nI applied for the ${role} role${at}.\n\n${ask}\n\n${sender}`.slice(0, bodyMax);
  return { subject, body };
};
// outreach-v17 (18 Nov pm): employer and school names in a draft must be spelt as in the profile (Config profile_names,
// filled privately). A near miss ("Dun & Bradstone") is put right: same first word and word count, the rest within about
// a third of its letters; a name of under 6 letters is only put right for letter case. Returns { text, fixed: [[was, now]] }.
const levDist = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length]; };
const fixProfileNames = (text, names) => {
  let t = String(text || ''); const fixed = [];
  for (const name of (names || CFG.profile_names || []).map(clean).filter(Boolean)) {
    const words = name.split(/\s+/), n = words.length;
    const first = n > 1 ? esc(words[0]) : "[\\p{L}&.'-]+";   // a window starts at the name's own first word
    const re = new RegExp('(?<![\\p{L}&])' + [first, ...Array(n - 1).fill("[\\p{L}&.'-]+")].join('\\s+') + "(?![\\p{L}])", 'giu');
    t = t.replace(re, w => {
      if (w === name) return w;
      const ws = w.split(/\s+/);
      if (name.length < 6) { if (lc(w) === lc(name)) { fixed.push([w, name]); return name; } return w; }
      if (lc(ws[0]) !== lc(words[0])) return w;
      const rest = lc(ws.slice(1).join(' ')), want = lc(words.slice(1).join(' '));
      const dist = n > 1 ? levDist(rest, want) : levDist(lc(w), lc(name));
      if (dist === 0 && lc(w) === lc(name) || (dist > 0 && dist <= Math.max(1, Math.ceil((n > 1 ? want : name).length / 3)) && (n > 1 || lc(w)[0] === lc(name)[0]))) { fixed.push([w, name]); return name; }
      return w;
    });
  }
  return { text: t, fixed };
};
// ---- UK sponsor check (sponsor-v1): the GOV.UK Register of Licensed Sponsors (Workers) ----
// A name's matching key, the way your shortlist matched names: lower case, "&" as "and", punctuation dropped, and the
// legal words Ltd / Limited / PLC / LLP / UK / Group / Holdings / The left out. "Wise Payments Limited" -> "wise payments".
// 27 Nov 2026 pm2 (Batch D): "International" is a legal word too, and accents are ignored ("Mölnlycke" = "Molnlycke").
const SPONSOR_DROP = new Set(['limited', 'ltd', 'plc', 'llp', 'lp', 'llc', 'inc', 'incorporated', 'uk', 'group', 'holdings', 'holding', 'the', 'international']);
const unaccent = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const sponsorKey = s => normName(unaccent(s).replace(/&/g, ' and ').replace(/\bu\.k\.?(?=\s|$|\))/gi, ' uk ')).split(' ').filter(w => w && !SPONSOR_DROP.has(w)).join(' ');
// one register row: { name, town, type, route } -> its route and rating. Licensed for you = a Skilled Worker row rated A
// (A Premium and A SME+ count); a B rating cannot sponsor new hires (GOV.UK, "Your licence rating").
const sponsorRating = type => /\bB rating\b/i.test(type) ? 'B' : /\(A( rating|\s*\(Premium\)|\s*\(SME\+?\))\)/i.test(type) ? 'A' : 'other';
// a register line (CSV: Organisation Name, Town/City, County, Type & Rating, Route), quoted fields allowed
const csvFields = line => {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
};
// The register as an index: key -> organisations (one per register name), each with its towns, routes and Skilled Worker rating.
// A "t/a" name is found by its legal part and by its trading name.
const sponsorIndex = csv => {
  const lines = String(csv || '').split(/\r?\n/);
  const head = csvFields(lines[0] || '').map(h => lc(h).trim());
  const col = k => head.findIndex(h => h.startsWith(k));
  const [ni, ti, ri, rt] = [col('organisation'), col('town'), col('type'), col('route')];
  const orgs = new Map(), index = new Map();
  if (ni < 0 || ri < 0 || rt < 0) return { orgs, index, rows: 0 };
  let rows = 0;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const f = csvFields(lines[i]);
    const name = clean(f[ni]);
    if (!name) continue;
    rows++;
    const id = lc(name);
    let o = orgs.get(id);
    if (!o) {
      o = { name, towns: [], routes: [], sw: '' };
      orgs.set(id, o);
      const [legal, trading] = name.split(/\s+(?:t\/a|trading as)\s+/i);
      const keys = [sponsorKey(legal), trading ? sponsorKey(trading) : ''].filter(Boolean);
      for (const k of [...new Set([...keys, ...keys.map(x => 'c:' + x.replace(/ /g, ''))])]) {
        if (!index.has(k)) index.set(k, []);
        index.get(k).push(o);
      }
    }
    const town = clean(f[ti]), route = clean(f[rt]), rating = sponsorRating(f[ri]);
    if (town && !o.towns.includes(town)) o.towns.push(town);
    if (route && !o.routes.includes(route)) o.routes.push(route);
    if (/^skilled worker$/i.test(route) && /^\s*worker\b/i.test(f[ri])) o.sw = o.sw === 'A' || rating === 'A' ? 'A' : rating === 'B' ? 'B' : o.sw || rating;
  }
  return { orgs, index, rows };
};
// What a register organisation means for you: Yes = Skilled Worker, A-rated; No otherwise (with why).
const sponsorLicence = o => !o ? { ok: false, why: 'not on the register' }
  : o.sw === 'A' ? { ok: true, why: `${o.name}: Skilled Worker, A-rated` }
  : o.sw === 'B' ? { ok: false, why: `${o.name}: B-rated (cannot sponsor new hires)` }
  : { ok: false, why: `${o.name}: on the register, but not for the Skilled Worker route (${o.routes.join('; ') || 'other routes'})` };
// A full legal name for comparing (score-v16): case, punctuation, "Ltd" = "Limited", "U.K." = "UK", a leading "The" and a
// trading name ("t/a Kite Social") ignored. "The Northgate Mutual Insurance Society, Limited" = "The Northgate Mutual
// Insurance Society Limited"; "Cardway UK Management Services LTD" = "... Limited".
const sponsorFullKey = s => lc(unaccent(clean(s))).split(/\s+(?:t\/a|trading as)\s+/)[0].replace(/&/g, ' and ').replace(/\bu\.k\.?(?=\s|$|\))/g, ' uk ').replace(/\bp\.\s?l\.\s?c\.?(?=\s|$|\))/g, ' plc ')   // C3: P.L.C. = Plc
  .replace(/[^a-z0-9]+/g, ' ').replace(/\bltd\b/g, 'limited').replace(/\bco\b/g, 'company').replace(/^\s*the\s+/, '').replace(/\s+the\s*$/, '').replace(/\s+/g, ' ').trim();   // score-v23: Companies House's "...LIMITED(THE)"
// The register organisation with that full name (an A-rated Skilled Worker one first), or null
const sponsorByFull = (reg, name) => {
  if (!reg.full) { reg.full = new Map(); for (const o of reg.orgs.values()) { const k = sponsorFullKey(o.name); if (!reg.full.has(k)) reg.full.set(k, []); reg.full.get(k).push(o); } }
  const list = reg.full.get(sponsorFullKey(name)) || [];
  return list.find(o => o.sw === 'A') || list[0] || null;
};
// Finds a company (a brand name, as in your workbook) on the register: your confirmed names first, then the exact key,
// then names that start with it. Your shortlist's Tier A names count as confirmed. Several possible names = Check.
//   reg: sponsorIndex(...); confirmed: { brand (any case) -> register name, or '' = not a sponsor }; tierA: Set of lower-case names
// Batch D (27 Nov 2026 pm2): a same-brand UK entity. A register name that is the brand followed only by these words
// ("Stripe Payments UK Ltd", "Clay Labs UK Ltd", "Motorway Online Limited", "Trainline.com Ltd") is the brand's own UK company.
const SAME_BRAND_WORDS = new Set(['payments', 'technology', 'technologies', 'tech', 'solutions', 'software', 'systems', 'labs', 'digital',
  'operations', 'markets', 'transportation', 'organisation', 'organization', 'online', 'platform', 'platforms', 'services', 'industry',
  'industries', 'europe', 'emea', 'global', 'com', 'co', 'io', 'ai', 'company', 'corporation', 'corp']);
const sponsorSameBrand = (k, key) => !!k && (key === k || (key.startsWith(k + ' ') && key.slice(k.length + 1).split(' ').every(w => SAME_BRAND_WORDS.has(w))));
// The names a brand is tried under, in order: as written; without a bracket or a " - Part of ..." tail; without ".com"/".io";
// without a region at the end ("Canon EMEA", "EY MENA", "Coople Switzerland"); and the parent in "Mitti by SafetyCulture".
const sponsorVariants = brand => {
  const b = clean(brand), out = [b];
  const add = x => { x = clean(x); if (x && !out.some(o => sponsorKey(o) === sponsorKey(x))) out.push(x); };
  const base = b.replace(/\s*\([^)]*\)/g, ' ').replace(/\s+[-–|]\s+.*$/, '');
  add(base);
  const noDom = base.replace(/\.(com|io|ai|co|net)\b/gi, ' ');
  add(noDom);
  add(noDom.replace(/\s+(emea|mena|middle east|switzerland|irl|ireland|europe|global|apac|gulf|uae|ksa)\s*$/i, ''));
  const by = b.match(/^.+?\s+by\s+(.+)$/i);
  if (by) add(by[1]);
  return out;
};
const sponsorFind = (brand, reg, confirmed, tierA) => {
  const vs = sponsorVariants(brand);
  let first = null;
  for (const v of vs) {
    const r = sponsorFind1(v, reg, confirmed, tierA || new Set());
    if (!first) first = r;
    if (r.org || r.match === 'confirmed') return v === vs[0] ? r : { ...r, why: `${r.why}, as "${v}"`, variant: v };
  }
  return first;
};
const sponsorFind1 = (brand, reg, confirmed, tierA) => {
  const k = sponsorKey(brand);
  const conf = Object.entries(confirmed || {}).find(([b]) => sponsorKey(b) === k || normName(b) === normName(brand));
  if (conf) {
    if (conf[1] && typeof conf[1] === 'object') conf[1] = conf[1].name || '';   // Batch D: { name, source, kind } in the private file
    if (!clean(conf[1])) return { match: 'confirmed', org: null, why: 'you confirmed it is not a licensed sponsor' };
    const org = reg.orgs.get(lc(clean(conf[1]))) || sponsorByFull(reg, conf[1]);
    return { match: 'confirmed', org, why: org ? 'confirmed name' : `confirmed name "${clean(conf[1])}" is not on the register` };
  }
  if (!k) return { match: 'none', org: null, why: 'no name' };
  // your Tier A names count as confirmed: one whose name is the brand, or starts with it, wins over any other match
  // ("Wise" = "Wise Payments Limited", not the charity "WISE"; "Palantir" = "Palantir Technologies UK Limited")
  if (tierA && tierA.size) {
    const hits = new Set();
    for (const key of [k, 'c:' + k.replace(/ /g, '')]) for (const o of reg.index.get(key) || []) if (tierA.has(lc(o.name))) hits.add(o);
    for (const [key, list] of reg.index) if (!key.startsWith('c:') && key.startsWith(k + ' ')) for (const o of list) if (tierA.has(lc(o.name))) hits.add(o);
    if (hits.size === 1) return { match: 'tier A', org: [...hits][0], why: 'your shortlist (Tier A)' };
  }
  // the exact key, or the same letters without spaces ("Auto Trader" = "Autotrader Limited")
  const exact = [...new Set([...(reg.index.get(k) || []), ...(reg.index.get('c:' + k.replace(/ /g, '')) || [])])];
  if (exact.length === 1) return { match: 'exact', org: exact[0], why: 'exact name' };
  const pickA = list => { const a = list.filter(o => tierA.has(lc(o.name))); return a.length === 1 ? a[0] : null; };
  if (exact.length > 1) {
    const a = pickA(exact);
    return a ? { match: 'tier A', org: a, why: 'your shortlist (Tier A)' } : { match: 'several', org: null, candidates: exact.slice(0, 3).map(o => o.name), why: `${exact.length} register names match "${brand}"` };
  }
  const loose = [];
  for (const [key, list] of reg.index) if (!key.startsWith('c:') && key.startsWith(k + ' ')) { loose.push(...list); if (loose.length > 60) break; }
  // none starts with it: a licensed name that contains it as a word ("Moneybox" in "Digital Moneybox Limited"), when there are a few
  if (!loose.length) {
    const inside = [];
    for (const [key, list] of reg.index) if (!key.startsWith('c:') && (' ' + key + ' ').includes(' ' + k + ' ')) inside.push(...list.filter(o => o.sw === 'A'));
    const uniq = [...new Set(inside)];
    if (uniq.length && uniq.length <= 3) return { match: 'contains', org: null, candidates: uniq.map(o => o.name), why: `no name starts with "${brand}"; licensed name(s) that contain it` };
  }
  if (loose.length) {
    const a = pickA(loose);
    if (a) return { match: 'tier A', org: a, why: 'your shortlist (Tier A)' };
    // Batch D: one A-rated same-brand UK entity (the brand plus only SAME_BRAND_WORDS) is the brand's own company
    const same = [...new Set(loose.filter(o => o.sw === 'A' && sponsorSameBrand(k, sponsorKey(o.name.split(/\s+(?:t\/a|trading as)\s+/i)[0]))))];
    if (same.length === 1) return { match: 'same brand', org: same[0], why: `same-brand UK entity on the register` };
    const lic = loose.filter(o => o.sw === 'A');
    return { match: 'loose', org: null, candidates: [...lic, ...loose.filter(o => o.sw !== 'A')].slice(0, 3).map(o => o.name), why: `no exact name; ${loose.length > 60 ? 'many' : loose.length} register name(s) start with "${brand}"` };
  }
  return { match: 'none', org: null, why: 'not on the register' };
};
// 27 Nov 2026 pm3: a company's legal name from its own web page (footer, imprint, terms, careers page). UK pages state it as
// "X Limited, registered in England and Wales (company number 01234567)", "Registered office: ... X Ltd" or "(c) 2026 X Ltd".
// Returns { names: [...legal names, most specific first], number } from the page's visible text.
const LEGAL_END = '(?:Limited|Ltd\\.?|PLC|P\\.L\\.C\\.|plc|LLP|L\\.L\\.P\\.)';
const LEGAL_NAME = `((?:[A-Z0-9][\\w&'’.\\-]*|\\(UK\\)|\\(U\\.K\\.\\)|and|&|of|the|de|\\+)(?:[ ,]+(?:[A-Z0-9][\\w&'’.\\-]*|\\(UK\\)|\\(U\\.K\\.\\)|and|&|of|the|de|\\+)){0,7}[ ,]+${LEGAL_END})`;
// footer link words a name can run into ("Privacy Policy Cookie Policy X Limited")
const LEGAL_NAV = /^(?:(?:Privacy|Cookies?|Policy|Notice|Terms|Conditions|of|Use|and|&|Accessibility|Sitemap|Site|Map|Contact|Us|All|Rights|Reserved|Home|Careers|About|Modern|Slavery|Statement|Legal|Settings|Preferences|Copyright|Gender|Pay|Gap|Report)[ ,]+)+(?=[A-Z0-9])/;
const legalNamesFrom = html => {
  const t = clean(stripHtml(String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, ' '))).replace(/©|&copy;/g, '(c)');
  const pats = [
    new RegExp(LEGAL_NAME + `[^.;]{0,60}?(?:is\\s+)?(?:a\\s+(?:private\\s+limited\\s+)?company\\s+)?(?:incorporated\\s+and\\s+)?registered\\s+in\\s+(?:England|Scotland|Northern\\s+Ireland|the\\s+UK|the\\s+United\\s+Kingdom)`, 'g'),
    new RegExp(`[Rr]egistered\\s+in\\s+(?:England|Scotland|Northern\\s+Ireland)(?:\\s+(?:and|&)\\s+Wales)?[^.;]{0,40}?\\b(?:as|by|name:?|under\\s+the\\s+name)\\s+` + LEGAL_NAME, 'g'),
    new RegExp(`(?:trading\\s+name\\s+of|operated\\s+by|owned\\s+by|is\\s+a\\s+trading\\s+name\\s+of)\\s+` + LEGAL_NAME, 'g'),
    new RegExp(`(?:\\(c\\)|[Cc]opyright)\\s*(?:\\d{4}(?:\\s*[-–]\\s*\\d{4})?\\s*)?` + LEGAL_NAME, 'g')
  ];
  const names = [];
  for (const re of pats) for (const m of t.matchAll(re)) {
    const n0 = m[1].replace(LEGAL_NAV, '');
    const n = clean(n0.replace(/^(?:the\s+|and\s+|&\s+|of\s+)+/i, (x) => /^the/i.test(x) ? x : '').replace(/^[,\s]+/, '')).replace(/\s+,/g, ',');
    if (n && n.split(' ').length <= 9 && !/^(Limited|Ltd|PLC|LLP)$/i.test(n) && !names.includes(n)) names.push(n);
  }
  const num = (t.match(/(?:company|registration|registered)\s+(?:registration\s+)?(?:no\.?|number|num\.?)\s*[:.]?\s*((?:SC|NI|OC|SO)?\d{6,8})\b/i) || [])[1] || '';
  return { names, number: num };
};
// The register organisation for a legal name found on a web page: the full legal name first, then its exact key
const legalOrg = (reg, names) => {
  for (const n of names || []) {
    const full = sponsorByFull(reg, n);
    if (full) return { org: full, name: n };
    const k = sponsorKey(n), ex = [...new Set([...(reg.index.get(k) || []), ...(reg.index.get('c:' + k.replace(/ /g, '')) || [])])];
    if (ex.length === 1) return { org: ex[0], name: n };
  }
  return null;
};
// Companies House status (from the free API, or your shortlist's Step 4): these mean "No"
const CH_BAD = /liquidation|administration|voluntary[- ]arrangement|insolvency|receivership|receiver|dissolved|removed|proposal[- ]to[- ]strike[- ]off|strike[- ]off/i;
// score-v23: a record closed because the company changed its legal form (a registered society that became a company, as Royal
// London's old record NF000331) says nothing about the company today: Check, never No. The register decides the licence.
const CH_UNCLEAR = /converted[- ]closed|closed[- ]on/i;   // score-v23: "closed-on" (an overseas branch closed) is Check too
// one Companies House status -> { status, note }: Yes (active), No (CH_BAD) or Check (CH_UNCLEAR)
const chVerdict = (status, detail, number) => {
  const s = [status, detail].filter(Boolean).join(', ');
  if (CH_UNCLEAR.test(s)) return { status: 'Check', note: `Companies House record ${number} is ${s} (${/closed[- ]on/i.test(s) ? 'a closed record, often an old branch or an earlier legal form' : 'the company changed its legal form'}); the register still lists it, so check the current record` };
  if (CH_BAD.test(s)) return { status: 'No', note: `Companies House: ${s} (${number})` };
  return { status: 'Yes', note: `Companies House active (${number})` };
};
// Companies House search results in the order to trust them: active first, then other live states, closed records last
const chRank = x => { const s = lc(x.company_status || ''); return s === 'active' ? 0 : CH_BAD.test(s) || CH_UNCLEAR.test(s) ? 2 : 1; };
// Alumni (C3): the schools searched for a role's market. A school is { name, match, not, markets, alumni_page }; markets
// empty = every market. The older Config form (a list of strings) is one school with those names, the first in notes.
const alumniSchools = market => {
  const AL = CFG.alumni || {}, list = AL.schools || [];
  const all = list.length && list.every(x => typeof x === 'string')
    ? [{ name: list[0], match: list, not: [], markets: [], alumni_page: AL.alumni_page || '' }]
    : list.filter(x => x && typeof x === 'object').map(x => ({ name: x.name, match: (x.match || []).length ? x.match : [x.name], not: x.not || [], markets: x.markets || [], alumni_page: x.alumni_page || '' }));
  return all.filter(x => !x.markets.length || x.markets.includes(market));
};
// The school a result names, or null. Every `not` phrase (another university with a similar name) is removed first, so
// "Northtown Metropolitan University" never counts as "University of Northtown" or "Northtown University".
const schoolIn = (text, schools) => {
  for (const s of schools) {
    let t = lc(text);
    for (const n of s.not) t = t.split(lc(n)).join(' # ');
    if (s.match.some(m => hasWord(t, m))) return s;
  }
  return null;
};
// ---------- Daily picks (Batch E, apply-v1) ----------
// The best Shortlisted, not-applied Pipeline rows, marked in Next Action "APPLY TODAY (n): <old text>". Order: SALES last;
// GTM and BA before the other tracks; fit 90+ before 85-89; market priority; newest posting; then fit and ID.
const pickCfg = () => CFG.daily_picks || {};
// 2 Dec 2026 (C3, C5): the run marks candidates "PICK (n)" (provisional); the 10:11 fix task turns the planner's final list into
// "APPLY TODAY (n)". Both marks are read as a pick mark; a run never removes an APPLY TODAY mark from a row that can still be picked.
const pickEsc = x => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pickRe = () => new RegExp('^\\s*(?:' + pickEsc(pickCfg().prefix || 'APPLY TODAY') + '|' + pickEsc(pickCfg().provisional_prefix || 'PICK') + ')\\s*\\(\\d+\\)\\s*:?\\s*', 'i');
const pickBase = s => clean(String(s || '').replace(pickRe(), ''));
const pickMark = (n, base, prov = false) => `${prov ? (pickCfg().provisional_prefix || 'PICK') : (pickCfg().prefix || 'APPLY TODAY')} (${n})` + (clean(base) ? ': ' + clean(base) : '');
const pickIsFinal = s => new RegExp('^\\s*' + pickEsc(pickCfg().prefix || 'APPLY TODAY') + '\\s*\\(\\d+\\)', 'i').test(String(s || ''));
const pickIsProv = s => !!pickRankOf(s) && !pickIsFinal(s);
const pickRankOf = s => { const m = String(s || '').match(pickRe()); return m ? Number((m[0].match(/\d+/) || [0])[0]) : 0; };
// 20 Nov 2026: a company name with a second name after a bar ("Fanspot | فانز سبوت") is the first name only
const coBar = s => { const t = clean(s), i = t.search(/[|｜¦∣]/); return i >= 2 && clean(t.slice(0, i)).length >= 2 ? clean(t.slice(0, i)) : t; };   // 21 Nov 2026: full-width and broken bars too
// 29 Nov 2026: a tagline after a dash with a space on either side is cut ("HyROI Solutions- An ISO-certified company" -> "HyROI
// Solutions"): the tail starts with a/an/the/your/our/we, or names a slogan word (certified, leading, company, provider...). A tail
// that is part of the name ("PwC - Middle East", "Rolls-Royce") stays.
const CO_TAG_START = /^(a|an|the|your|our|we|we're|where|making|building|powering|empowering|helping|leading|trusted)/i;
const CO_TAG_WORDS = /\b(certified|iso|leading|leader|leaders|award[- ]winning|company|provider|partner|experts?|specialists?|since|trusted|innovative|excellence|solutions? for|powered by|you can trust|world'?s|global leader)\b/i;
const coName = s => {
  const t = coBar(s), m = t.match(/^(.{2,}?)(?:\s+[-–—]\s*|\s*[-–—]\s+)(.+)$/);
  if (!m) return t;
  const head = clean(m[1]), tail = clean(m[2]);
  if (head.length < 2 || tail.split(/\s+/).length < 2) return t;
  return CO_TAG_START.test(tail) || CO_TAG_WORDS.test(tail) ? head : t;
};
// 20 Nov 2026: the words in a Notes cell that the agent did not write (Muiz's own note), '' when none. Each sentence or line the
// agent writes starts with one of AGENT_NOTE; anything else is taken as his. Used to flag an Expired row he had a note on.
const AGENT_NOTE = /^(\[|New \(24h\)|Years not stated|No contact|Searched |Tools named|Pack: |Expired |Applied|Inbox \d|Posting |Reposted|Details from|Added by|Needs |Tier [AB] |Recruitment agency|Scored from|Product title|Manager (title|level)|Senior title|\w+ preferred, not required|Mentions |Pay in the posting|Date unknown|Check: |Check |Your own Job Link|Market |Limited to|Not accepting|Rejection|Sent \d|Not sending|Role \w+ \d|Contact|Hunter|Email|One Google search|LinkedIn|UK[: ]|Right to work|Visa|Sponsor|Too old|Kept|APPLY TODAY|Parked|Language|First of|Salary|Location|Remote|Other market|Note: |Alumni|Follow-up|Descriptions|Found |Board|Careers|Duplicate|Same role|Agency|Nationals|Security|V\.I\.E|On-site|Approximate|Date from|Posted|Freshness|Score|Fit |Model|Groq|Gemini|recruiter: |kept|one Google search|see whether|open the LinkedIn|no pay|Status left|US only|\w+( and \w+)? preferred|From score-v|Withdrawn|Pay \d)/;
const AGENT_NOTE_ANY = /\(Hunter\)|set by agent|\(agent\)|by the agent|by agent \d|results, \d+ plausible|profiles, none qualified|\(open check|Status unchanged/i;
const ownNoteOf = notes => {
  const bits = String(notes || '').split(/\n+/).flatMap(l => l.split(/(?<=[.!?])\s+(?=\S)/)).map(x => clean(x)).filter(Boolean);
  const mine = bits.filter(x => !AGENT_NOTE.test(x) && !AGENT_NOTE_ANY.test(x) && !/^(private\/|https?:\/\/)/.test(x));
  return clean(mine.join(' ')).slice(0, 160);
};
const packDirName = (company, role) => [coName(company), role].map(x => String(x || '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/)
  .map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('').slice(0, 40)).filter(Boolean).join('_');
const packPath = (company, role, day = CFG.today) => `${pickCfg().pack_root || 'private/Applications'}/${day}/${packDirName(company, role)}/`;
// rows: { id, company, role, track, market, tier, fit, posted, added (Excel day numbers), status, applied, next, notes, sponsor }
// 27 Nov 2026 pm2 (B4, Muiz): "Fit set by me" anywhere in a row's Notes means Muiz set its Fit Score and Tier himself: the agent
// never changes them (pick re-score, scoring or any fix run)
const fitSetByMe = notes => /fit set by me/i.test(String(notes || ''));
const pickWhy = (r, todayDay, minFit) => {
  const P = pickCfg();
  if (lc(r.status) !== 'shortlisted') return 'status';
  if (clean(r.applied)) return 'applied';
  if (String(r.tier) !== String(P.tier || 'A')) return 'tier';
  if (!(Number(r.fit) >= Number(minFit != null ? minFit : (P.min_fit || 85)))) return 'fit';
  const d = Number(r.posted) || Number(r.added);
  if (!d || todayDay - Math.floor(d) > Number(P.max_age_days || 7)) return 'age';
  if (P.uk_sponsor_yes !== false && r.market === 'UK' && lc(r.sponsor) !== 'yes') return 'uk sponsor';
  if (r.sector && consultingSkip(r.role, r.sector)) return 'consulting skip';
  if (r.company && agencyWhy(r.company, '', '')) return 'agency';
  if (/(^|\n)Not a pick \d{4}-\d{2}-\d{2}:/.test(String(r.notes || ''))) return 'not a pick';   // 28 Nov 2026: a fix run took the row out of the picks   // 28 Nov 2026: an agency or go-between is never a pick
  if (lowPayWhy(r.role, r.salary, r.market) || /(^|\n)Check level and pay:/.test(String(r.notes || ''))) return 'low pay';   // 29 Nov 2026
  if (r.board_unread) return 'board unread';   // 27 Nov 2026 pm2 (A2): its company's own board could not be read today   // 27 Nov 2026 pm2: GRC/compliance at a consulting target
  if (P.need_text !== false && r.has_text === false) return 'no job text';   // 20 Nov 2026
  return '';
};
// C9 (2 Dec 2026): within the 7-day window, a role posted 0-2 days ago ranks before 3-4 and 5-7 days, inside its fit band
const freshBand = (r, todayDay = xlDate(CFG.today)) => { const d = Math.floor(Number(r.posted) || Number(r.added) || 0), ago = d ? todayDay - d : 99;
  const bands = pickCfg().fresh_bands || [2, 4, 7]; const i = bands.findIndex(x => ago <= x); return i < 0 ? bands.length : i; };
const daysAgoOf = (r, todayDay = xlDate(CFG.today)) => { const d = Math.floor(Number(r.posted) || Number(r.added) || 0); return d ? todayDay - d : null; };
const efFit = r => Number(r.fit) + (typeof abroadBoost === 'function' ? abroadBoost(r) : 0);   // score-v42: the Gulf hire-from-abroad boost, ranking only
const pickOrder = (a, b) => {
  const P = pickCfg(), first = P.first_tracks || ['GTM', 'BA'], hi = Number(P.high_fit || 90);
  const mk = m => { const i = (CFG.market_priority || []).findIndex(g => g.includes(m)); return i < 0 ? 99 : i; };
  const day = r => Math.floor(Number(r.posted) || Number(r.added) || 0);
  return lastTrack(a.track) - lastTrack(b.track) || (first.includes(a.track) ? 0 : 1) - (first.includes(b.track) ? 0 : 1)
    || (efFit(a) >= hi ? 0 : 1) - (efFit(b) >= hi ? 0 : 1) || freshBand(a) - freshBand(b) || mk(a.market) - mk(b.market) || day(b) - day(a)
    || efFit(b) - efFit(a) || Number(a.id) - Number(b.id);
};
// 2 Dec 2026 (C2, C3, C9): the candidate list. Up to target x (1 + candidate_extra) rows that can be picks (pickWhy), in the focus
// market only when one is set, at most company_limit.max applications to one company in company_limit.days (Applied Dates plus
// this list; dream targets exempt), then filled from Tier A fit fill_min_fit..min_fit-1 ("Filled from 80-84"). The first target
// rows carry "PICK (n)" until the planner's review; an APPLY TODAY mark the fix task set stays while the row can still be picked.
// Returns { ranked (the candidates, rank 1..), changes [{ id, next, notes, rank, drop_final }], blocked, filled, target, need }.
const dailyPicks = (rows, todayDay) => {
  const P = pickCfg(), tgt = appsTarget(), need = Math.ceil(tgt * (1 + Number(P.candidate_extra ?? 0.5)));
  const L = P.company_limit || {}, limMax = Number(L.max || 0), limDays = Number(L.days || 30);
  const coKey = r => normName(coName(r.company || ''));
  const applied = new Map();
  for (const r of rows) { const d = Math.floor(toMs(r.applied) > 0 ? (toMs(r.applied) - XL_EPOCH) / 864e5 : 0); if (d && todayDay - d <= limDays) applied.set(coKey(r), (applied.get(coKey(r)) || 0) + 1); }
  const taken = new Map(), blocked = [];
  const take = (list, out, filled) => { for (const r of list) { if (out.length >= need) break;
    const k = coKey(r), n = (applied.get(k) || 0) + (taken.get(k) || 0);
    if (limMax > 0 && n >= limMax && !r.dream && !dreamTarget(r.company)) { blocked.push(r); continue; }
    taken.set(k, (taken.get(k) || 0) + 1); out.push(filled ? { ...r, filled: true } : r); } };
  const pool = rows.filter(r => inFocus(r.market));
  const top = [];
  take(gulfSalesOrder(pool.filter(r => !pickWhy(r, todayDay)).sort(pickOrder)), top, false);   // score-v42: about 1 in 3 Gulf places for AM/AE/BD roles
  if (top.length < need && Number(P.fill_min_fit) > 0 && Number(P.fill_min_fit) < Number(P.min_fit || 85)) {
    const have = new Set(top.map(r => String(r.id)));
    take(pool.filter(r => !have.has(String(r.id)) && !blocked.includes(r) && pickWhy(r, todayDay) === 'fit' && !pickWhy(r, todayDay, P.fill_min_fit)).sort(pickOrder), top, true);
  }
  const ranked = top.map((r, i) => ({ ...r, rank: i + 1, provisional: i < tgt, days_ago: daysAgoOf(r, todayDay), pack: packPath(r.company, r.role) }));
  const byId = new Map(ranked.map(r => [String(r.id), r]));
  const blockedIds = new Set(blocked.map(r => String(r.id)));
  const changes = [];
  for (const r of rows) {
    if (!inFocus(r.market)) continue;   // Part B: other markets' marks are left as they are
    const p = byId.get(String(r.id)), base = pickBase(r.next), cur = r.next || '';
    const ineligible = !!pickWhy(r, todayDay, P.fill_min_fit) || blockedIds.has(String(r.id));
    let next = cur;
    if (p && p.provisional) next = pickIsFinal(cur) ? cur : pickMark(p.rank, base, true);
    else if (pickIsProv(cur) || (pickIsFinal(cur) && ineligible)) next = base;
    let notes = r.notes || '';
    const addLine = line => { if (!String(notes).includes(line.replace(/ \d{4}-\d{2}-\d{2}.*$/, ''))) notes = (clean(notes) ? notes + '\n' : '') + line; };
    if (blockedIds.has(String(r.id))) addLine(`Not a pick ${CFG.today}: company limit (${limMax} in ${limDays} days)`);
    if (p && p.provisional && p.filled) addLine(`Filled from 80-84 ${CFG.today}`);
    if (next !== cur || notes !== (r.notes || '')) changes.push({ id: r.id, next, notes, is_new: !!r.is_new, rank: p && p.provisional ? p.rank : 0, drop_final: pickIsFinal(cur) && next === base,
      note_add: notes !== (r.notes || '') ? String(notes).slice(String(r.notes || '').length).replace(/^\n/, '') : '' });
  }
  return { ranked, changes, blocked: [...new Map(blocked.map(r => [String(r.id), r])).values()], filled: ranked.filter(r => r.filled), target: tgt, need };
};
// ---- open check (score-v30, 19 Nov 2026): is a Pipeline row's posting still open? ----
// Visible text only (scripts and styles removed first: translation strings in page scripts never count).
const ocCfg = () => CFG.open_check || {};
const visibleText = html => clean(stripHtml(String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, ' ')));
// '' = no closed wording; else the phrase found. LinkedIn's own wording gives 'Not accepting applications'.
const closedWording = html => {
  const t = lc(visibleText(html));
  for (const p of ocCfg().closed_phrases || []) if (t.includes(lc(p))) return p;
  return '';
};
const ocLinkedIn = r => { for (const c of ['LinkedIn URL', 'Job Link', 'Apply Link']) { const u = clean(cellOf(r, c)); if (/linkedin\.com\/jobs\/view\//i.test(u) && linkedInJobId(u)) return u; } return ''; };
// score-v32: the first of Job Link and Apply Link that is the company's own posting (a LinkedIn Job Link no longer hides the Apply Link)
const ocCompanyLink = r => { for (const c of ['Job Link', 'Apply Link']) { const u = clean(unlink(cellOf(r, c))); if (/^https?:\/\//i.test(u) && !/linkedin\.com/i.test(u)) return u; } return ''; };
// The rows to check, in order: rows marked APPLY TODAY, then rows that could be picked, then other Shortlisted rows, then
// Applied and later open rows (their Status never changes: a Notes line once). Within a group, the oldest check first.
const openCheckQueue = (rows, checked, todayDay) => {
  const P = pickCfg(), fill = Number(P.fill_min_fit) || Number(P.min_fit || 85);
  const out = [];
  for (const r of rows) {
    const st = clean(cellOf(r, 'Status')), id = String(cellOf(r, 'ID'));
    if (!id || !isActiveStatus(st)) continue;
    const later = lc(st) !== 'shortlisted';
    if (later && /Posting closed \d{4}-\d{2}-\d{2}/.test(String(cellOf(r, 'Notes')))) continue;
    const pr = { status: st, applied: cellOf(r, 'Applied Date'), tier: cellOf(r, 'Tier'), fit: Number(cellOf(r, 'Fit Score')), market: cellOf(r, 'Market'), sponsor: 'yes',
      posted: (ms => Number.isFinite(ms) ? Math.floor((ms - XL_EPOCH) / 864e5) : 0)(toMs(cellOf(r, 'Posted Date'))), added: (ms => Number.isFinite(ms) ? Math.floor((ms - XL_EPOCH) / 864e5) : 0)(toMs(cellOf(r, 'Date Added'))) };
    const group = later ? 3 : pickRankOf(cellOf(r, 'Next Action')) ? 0 : !pickWhy(pr, todayDay, fill) ? 1 : 2;
    out.push({ id, row: r, group, later, last: String((checked || {})[id] || ''), li: ocLinkedIn(r), page: ocCompanyLink(r), company: cellOf(r, 'Company'), role: cellOf(r, 'Role') });
  }
  return out.sort((a, b) => a.group - b.group || (a.last < b.last ? -1 : a.last > b.last ? 1 : 0) || Number(a.id) - Number(b.id));
};
// score-v30: a score reply whose postings array came back split into pieces (IG Group, 19 Nov 2026): [ {job_id, criteria{3 keys}},
// {domain_relevance:{...}}, "fit_score", ":95", "fit_reason", ":", "Strong ...", "skills...", "eligibility_flags", ":", [], ... ].
// Pieces after a posting are folded back into it: an object holding rubric keys goes into its criteria; a known field name is
// followed by ":value" or ":" and the value(s). Well-formed postings come back unchanged.
const repairPostings = (arr, rubricKeys) => {
  if (!Array.isArray(arr) || arr.every(x => x && typeof x === 'object' && !Array.isArray(x) && x.job_id)) return arr;
  const FIELDS = ['fit_score', 'fit_reason', 'eligibility_flags', 'missing_info', 'contacts', 'job_id'];
  const out = []; let cur = null, key = null, vals = [];
  const flush = () => {
    if (!cur || !key) { key = null; vals = []; return; }
    let v = vals.length === 1 ? vals[0] : vals.every(x => typeof x === 'string') ? vals.join(', ') : vals.find(x => Array.isArray(x)) || vals[0];
    if (key === 'fit_score' && typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v)) v = Number(v);
    if (v !== undefined) cur[key] = v;
    key = null; vals = [];
  };
  for (const x of arr) {
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      flush();
      if (x.job_id) { cur = { ...x, criteria: { ...(x.criteria || {}) } }; out.push(cur); continue; }
      if (!cur) continue;
      for (const [k, v] of Object.entries(x)) { if ((rubricKeys || []).includes(k)) cur.criteria[k] = v; else if (FIELDS.includes(k)) cur[k] = v; }
      continue;
    }
    if (typeof x === 'string' && FIELDS.includes(x.trim())) { flush(); key = x.trim(); continue; }
    if (!key) continue;
    if (typeof x === 'string' && x.trim().startsWith(':')) { const rest = x.trim().slice(1).trim(); if (rest) vals.push(rest); continue; }
    vals.push(x);
  }
  flush();
  return out;
};
// score-v42 (3 Dec 2026, approved by Muiz): fit adjustments in code, after the model's score (no extra tokens). Each part is
// { kind, pts, why }; `hold` is a reason that holds the role instead; `missing` adds to Missing Info. The total is never above 0.
//   eligibility: Netherlands employer not an IND recognised sponsor = hold, status unknown or unclear = nl_unchecked;
//                Ireland stated yearly salary under ie_floor_eur = hold, no salary = ie_no_salary
//   seniority:   a senior word in the title (Account Manager and junior manager titles excepted) or 5+ years asked = senior;
//                4 years asked = years4 (not added to the senior penalty)
//   experience:  each gap (answer bank 12b) the posting asks for as a requirement = gap, at most gap_max in all;
//                a pure software or data engineering role whose stack he lacks = eng
const FA = () => CFG.fit_adjust || {};
const faSentences = text => String(text || '').replace(/\s+/g, ' ').replace(/\b(e\.g|i\.e|etc)\.(?=\s*[,(]?\s*\S)/gi, '$1').split(/(?<=[.!?;•·])\s+|\s+(?=[-•·]\s)/).map(x => x.trim()).filter(Boolean);
const FA_NICE = /\b(nice to have|a plus|is a plus|bonus|desirable|preferred|preferably|ideally|advantage|advantageous|beneficial|would be great|not required|not essential)\b/i;
const FA_NEED = /\b(must|required|requirement|essential|you have|you'll have|you will have|you bring|you'll bring|experience (?:in|with|of|using|managing|owning|leading)|proven|strong|solid|hands-on|knowledge of|proficien\w*|expertise|own(?:ing)? the|responsible for|administ\w+|minimum|at least)\b/i;
const faGapHits = (title, text, company) => {
  const F = FA(), out = [];
  const co = clean(company);   // the employer's own name is not a tool ("Databricks" at Databricks)
  const strip = x => co && co.length > 2 ? String(x).split(new RegExp(esc(co), 'ig')).join(' ') : String(x);
  title = strip(title); text = strip(text);
  const sents = faSentences(text).filter(s => FA_NEED.test(s) && !FA_NICE.test(s));
  for (const [label, kws] of Object.entries(F.gaps || {})) {
    const inTitle = kws.find(k => hasWord(lc(title), lc(k)));
    const inReq = inTitle || kws.find(k => sents.some(s => hasWord(lc(s), lc(k))));
    if (inReq) out.push(`${label} ("${inReq}"${inTitle ? ' in the title' : ''})`);
  }
  return out;
};
const faJuniorManager = t => (FA().junior_manager || []).some(k => hasWord(t, k)) || /\bmanager\s+(?:i|ii|1|2)\b/.test(t);
const faSeniorWord = title => {
  const t = lc(expandAbbr(title)).replace(/\blead[\s-]+gen(?:eration)?\b/g, ' ');   // "Lead Generation" is not a level
  const w = (FA().senior_words || []).find(k => hasWord(t, k));
  if (!w) return '';
  if (w === 'manager' && faJuniorManager(t) && !(FA().senior_words || []).some(k => k !== 'manager' && hasWord(t, k))) return '';
  return w;
};
// a stated salary as a yearly figure in EUR, or NaN (not EUR, or no figure). The lower end of a range counts.
const faYearlyEur = salary => {
  const s = lc(String(salary || ''));
  if (!s || !/€|\beur\b/.test(s)) return NaN;
  const m = s.match(/(\d[\d,.]*)\s*(k)?/);
  if (!m) return NaN;
  let n = Number(m[1].replace(/,/g, '').replace(/\.(?=\d{3}\b)/g, ''));
  if (m[2]) n *= 1000;
  if (!Number.isFinite(n) || !n) return NaN;
  const per = /per hour|\/hour|hourly/.test(s) ? 1950 : /per day|\/day|daily/.test(s) ? 220 : /per week|\/week|weekly/.test(s) ? 52 : /per month|\/month|monthly/.test(s) ? 12 : 1;
  return n * per;
};
const fitAdjust = ({ title, text, market, salary, nl_sponsor, years, company }) => {
  const F = FA(), parts = [], missing = [];
  let hold = '';
  if (!F.enabled) return { total: 0, parts, hold, missing, note: '' };
  const mk = normMarket(market);
  // eligibility
  if (mk === 'Netherlands') {
    const st = nl_sponsor && nl_sponsor.status;
    if (st === 'No') hold = `NL: employer not an IND recognised sponsor${nl_sponsor.why ? ` (${nl_sponsor.why})` : ''}`;
    else if (st !== 'Yes') parts.push({ kind: 'eligibility', pts: F.nl_unchecked || -15, why: `NL employer's IND sponsor status ${st === 'Check' ? 'unclear' + (nl_sponsor.why ? ` (${nl_sponsor.why})` : '') : 'not checked'}` });
  }
  if (mk === 'Ireland') {
    const y = faYearlyEur(salary), floor = F.ie_floor_eur || 40904;
    if (Number.isFinite(y) && y < floor) hold = `IE: below Critical Skills minimum (EUR ${floor.toLocaleString('en-GB')})`;
    else if (!clean(salary)) { parts.push({ kind: 'eligibility', pts: F.ie_no_salary || -5, why: 'IE salary not stated (permit minimum unknown)' }); missing.push('salary (IE permit minimum)'); }
  }
  // seniority
  const yrs = Number.isFinite(years) ? years : (yearsIn(text || '').quote ? yearsIn(text || '').n : NaN);
  const sw = faSeniorWord(title);
  if (sw || yrs >= 5) parts.push({ kind: 'seniority', pts: F.senior || -15, why: sw ? `"${sw}" in the title` : `asks ${yrs}+ years` });
  else if (yrs === 4) parts.push({ kind: 'seniority', pts: F.years4 || -8, why: 'asks 4 years' });
  // experience match
  const t = lc(expandAbbr(title));
  const eng = (F.eng_titles || []).some(k => hasWord(t, k)) && !(CFG.engineer_titles_ok || []).some(k => hasWord(t, lc(k)));
  const stack = eng ? (F.eng_stack || []).filter(k => hasWord(lc(text || ''), k)) : [];
  if (eng && stack.length) parts.push({ kind: 'experience', pts: F.eng || -20, why: `engineering role, stack he lacks (${stack.slice(0, 3).join(', ')})` });
  else {
    const gaps = faGapHits(title, text, company);
    if (gaps.length) parts.push({ kind: 'experience', pts: Math.max(F.gap_max || -20, gaps.length * (F.gap || -10)), why: `core requirement he lacks: ${gaps.join('; ')}` });
  }
  const total = parts.reduce((a, p) => a + p.pts, 0);
  const note = parts.length ? 'Fit Adjust: ' + parts.map(p => `${p.kind} ${String(p.pts).replace('-', '−')}: ${p.why}`).join('; ') : '';
  return { total, parts, hold, missing, note };
};
// The NL IND public register (score-v42): the page's table rows (Organisation, KVK number) as an index like the UK one.
const NL_DROP = new Set(['b', 'v', 'bv', 'n', 'nv', 'b.v', 'n.v', 'holding', 'holdings', 'group', 'groep', 'the', 'de', 'nederland', 'netherlands', 'international', 'europe', 'benelux']);
const nlKey = s => normName(unaccent(s).replace(/&/g, ' and ').replace(/\bb\.\s?v\.?|\bn\.\s?v\.?/gi, ' bv ')).split(' ').filter(w => w && !NL_DROP.has(w)).join(' ');
const nlIndex = html => {
  const orgs = new Map(), index = new Map();
  let rows = 0;
  if (Array.isArray(html)) {   // a list of register names (NL Sponsor's nl_names)
    for (const name of html) { const o = { name: clean(name), kvk: '' }; if (!o.name) continue; rows++; orgs.set(lc(o.name), o); const k = nlKey(o.name);
      for (const key of [...new Set([k, 'c:' + k.replace(/ /g, '')])]) { if (!key || key === 'c:') continue; if (!index.has(key)) index.set(key, []); index.get(key).push(o); } }
    return { orgs, index, rows, date: '' };
  }
  const re = /<tr[^>]*>\s*<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const name = clean(decodeEnt(m[1].replace(/<[^>]+>/g, ' '))), kvk = clean(m[2].replace(/<[^>]+>/g, ''));
    if (!name || /^organisation$/i.test(name)) continue;
    rows++;
    const o = { name, kvk };
    orgs.set(lc(name), o);
    const k = nlKey(name);
    for (const key of [...new Set([k, 'c:' + k.replace(/ /g, '')])]) { if (!key || key === 'c:') continue; if (!index.has(key)) index.set(key, []); index.get(key).push(o); }
  }
  const date = (String(html || '').match(/last updated on (\d{1,2} [A-Z][a-z]+ \d{4})/) || [])[1] || '';
  return { orgs, index, rows, date };
};
const NL_SAME = new Set([...SAME_BRAND_WORDS, 'sales', 'nederland', 'netherlands', 'benelux', 'europe', 'b.v', 'bv', 'amsterdam', 'rotterdam', 'eindhoven', 'utrecht', 'operations', 'services', 'retail']);
// Yes = a register name for the brand (confirmed, exact, same letters, or the brand plus only company words); No = no register
// name equals, starts with or contains the brand; Check = several or loose candidates
const nlFind = (brand, reg, confirmed) => {
  const tryOne = b => {
    const k = nlKey(b);
    const conf = Object.entries(confirmed || {}).find(([x]) => nlKey(x) === k);
    if (conf) {
      const v = conf[1] && typeof conf[1] === 'object' ? conf[1].name || '' : conf[1];
      if (!clean(v)) return { status: 'No', why: 'you confirmed it is not a recognised sponsor', match: 'confirmed' };
      const o = reg.orgs.get(lc(clean(v))) || (reg.index.get(nlKey(v)) || [])[0];
      return o ? { status: 'Yes', why: `confirmed name ${o.name}`, match: 'confirmed', name: o.name } : { status: 'Check', why: `confirmed name "${clean(v)}" is not on the register`, match: 'confirmed' };
    }
    if (!k) return { status: 'Check', why: 'no name', match: 'none' };
    const exact = [...new Set([...(reg.index.get(k) || []), ...(reg.index.get('c:' + k.replace(/ /g, '')) || [])])];
    if (exact.length) return { status: 'Yes', why: `on the IND register as ${exact[0].name}`, match: 'exact', name: exact[0].name };
    const loose = [];
    for (const [key, list] of reg.index) if (!key.startsWith('c:') && key.startsWith(k + ' ')) loose.push(...list);
    const same = [...new Set(loose.filter(o => nlKey(o.name).slice(k.length + 1).split(' ').every(w => NL_SAME.has(w))))];
    if (same.length) return { status: 'Yes', why: `on the IND register as ${same[0].name}`, match: 'same brand', name: same[0].name };
    if (loose.length) return { status: 'Check', why: `no exact name; register name(s) start with "${b}": ${[...new Set(loose)].slice(0, 3).map(o => o.name).join('; ')}`, match: 'loose' };
    const inside = [];
    if (k.length >= 4) for (const [key, list] of reg.index) if (!key.startsWith('c:') && (' ' + key + ' ').includes(' ' + k + ' ')) inside.push(...list);
    if (inside.length && inside.length <= 3) return { status: 'Check', why: `register name(s) contain "${b}": ${inside.map(o => o.name).join('; ')}`, match: 'contains' };
    return { status: 'No', why: 'not on the IND public register', match: 'none' };
  };
  // every variant is tried ("Rituals (B Corp)" as written, then "Rituals"): Yes or a confirmed name wins, then Check, then No
  let best = null;
  for (const v of sponsorVariants(brand)) {
    const r = tryOne(v);
    if (r.status === 'Yes' || r.match === 'confirmed') return r;
    if (!best || (best.status === 'No' && r.status === 'Check')) best = r;
  }
  return best || { status: 'Check', why: 'no name', match: 'none' };
};
// score-v42 (Part 1.4): the re-score of one Shortlisted row from its saved text (private/fit_rescore.mjs and fix runs).
// r: { id, fit, tier, status, notes, adj: fitAdjust(...) }. Returns { skip } or { fit, tier, not_pick, note }.
const fitRescorePlan = (r, day = CFG.today) => {
  const F = CFG.fit_adjust || {};
  if (lc(r.status) !== 'shortlisted') return { skip: 'not Shortlisted' };
  if (fitSetByMe(r.notes)) return { skip: 'fit set by me' };
  if (/(^|\n)Fit Adjust \d{4}-\d{2}-\d{2}:/.test(String(r.notes || ''))) return { skip: 'already adjusted' };
  const raw = Number(r.fit);
  if (!Number.isFinite(raw)) return { skip: 'no fit score' };
  const adj = r.adj || { total: 0, parts: [] };
  const fit = Math.max(0, raw + (adj.total || 0));
  let tier = String(r.tier || '');
  if (tier === 'A' && fit < (F.tier_a_min || 85)) tier = 'B';
  const why = (adj.parts || []).map(p => p.why).join('; ') || (adj.hold || '');
  const not_pick = (fit < (F.not_pick_below || 75) && (adj.total || 0) < 0) || adj.hold ? `Not a pick ${day}: fit adjusted (${adj.hold || why})` : '';
  const note = `Fit Adjust ${day}: raw ${raw} -> ${fit}${adj.total ? ` (${(adj.note || '').replace(/^Fit Adjust: /, '')})` : ''}${tier !== r.tier ? `; Tier ${r.tier} -> ${tier}` : ''}`;
  return { fit, tier, not_pick, note, changed: fit !== raw || tier !== r.tier || !!not_pick };
};
// score-v42 (Part 4): Gulf roles. About gulf_sales_share (1 in 3) of the Gulf places in the candidate list go to account
// manager, key account manager, account executive or business development roles (never SDR/BDR) when enough qualify; the
// "track first" order otherwise puts every one of them after GTM, BA, STRAT and PRODUCT.
const GULF = ['UAE', 'Saudi Arabia', 'Qatar'];
const GULF_SALES = /\b(key account manager|account manager|account executive|business development (manager|executive|lead|specialist|associate))\b/i;
const isGulfSales = r => GULF.includes(normMarket(r.market)) && GULF_SALES.test(expandAbbr(r.role || '')) && !sdrTitle(r.role || '');
const gulfSalesOrder = (list, share = Number((CFG.daily_picks || {}).gulf_sales_share ?? 0.33)) => {
  if (!(share > 0)) return [...list];
  const rest = [...list], out = [];
  let g = 0, gs = 0;
  while (rest.length) {
    let i = 0;
    const x = rest[0];
    if (GULF.includes(normMarket(x.market)) && !isGulfSales(x) && Math.round((g + 1) * share) > gs) { const j = rest.findIndex(isGulfSales); if (j > 0) i = j; }
    const y = rest.splice(i, 1)[0];
    if (GULF.includes(normMarket(y.market))) { g++; if (isGulfSales(y)) gs++; }
    out.push(y);
  }
  return out;
};
// +3 in the candidate ranking (never the Fit Score) for a Gulf employer that clearly hires from abroad: the posting offers
// relocation or a visa, or names itself a multinational, a group or a VC-backed scale-up, or it is a dream target
const ABROAD = /\b(relocation|relocate|visa (is )?provided|visa sponsorship (is )?(provided|available|offered)|employment visa|residence visa provided|multinational|global (company|organisation|organization|leader)|offices in \d+ countries|vc[- ]backed|venture[- ]backed|series [a-d]\b)/i;
const abroadBoost = r => {
  if (!GULF.includes(normMarket(r.market))) return 0;
  const pts = Number((CFG.daily_picks || {}).abroad_boost ?? 3);
  const t = [r.text, r.jd, r.notes].filter(Boolean).join(' ');
  return ABROAD.test(t) || /\b(group|holding|holdings)\b/i.test(String(r.company || '')) || (r.company && dreamTarget(r.company)) ? pts : 0;
};
