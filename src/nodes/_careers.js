// ---- careers-site readers (score-v20, Batch B) ----
// Each reader lists a company's own careers site through the public data its own pages use (no login, no key) and
// returns postings in the shape Parse Jobs and the board check already use: id, title, url (with the job ID), location,
// remote, posted_ms + date_source + date_trusted, description. Requests are paced per site and pages are small. A bot
// check, a block or a sign-in answer stops that site for the run ("blocked"): nothing works around it.
const CSX = CFG.careers_sites || {};
const csMarkets = () => Object.entries(CSX.countries || {}).filter(([m]) => (CFG.market_priority || []).flat().includes(m));
const csCountryOf = name => { const n = lc(clean(name)); const e = csMarkets().find(([, names]) => names.some(x => lc(x) === n)); return e ? e[0] : ''; };
const csDays = s => { s = lc(s); if (/today|just posted|hours? ago/.test(s)) return 0; if (/yesterday/.test(s)) return 1; const m = s.match(/(\d+)(\+?)\s*days?/); return m ? Number(m[1]) + (m[2] ? 1 : 0) : null; };
const csDayMs = d => Date.parse(new Date(CFG.started_ms - d * 864e5).toISOString().slice(0, 10) + 'T00:00:00Z');
const csMs = v => { if (v == null || v === '') return null; if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;
  const s = String(v).trim(), us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);   // SuccessFactors: MM/DD/YYYY
  const t = us ? Date.UTC(+us[3], +us[1] - 1, +us[2]) : Date.parse(s.replace(/\s+/g, ' ').replace(/ UTC (\d{4})$/, ' $1 UTC'));
  return Number.isFinite(t) ? t : null; };
// score-v29: day/month/year or month/day/year in a whole list ("17/09/2026" anywhere = day first; none over 12 either way = day first)
const csSlashDmy = vals => { const ms = vals.map(v => String(v || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)).filter(Boolean); return ms.some(m => +m[1] > 12) || !ms.some(m => +m[2] > 12); };
const csSlashMs = (v, dmy) => { const m = String(v || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? (dmy ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : Date.UTC(+m[3], +m[1] - 1, +m[2])) : csMs(v); };
const csFresh = ms => ms == null || (CFG.started_ms - ms) / 864e5 <= CFG.freshness_days + 1;
const csAttr = s => clean(stripHtml(String(s || '').replace(/&amp;/g, '&')));
const csAbs = (href, host) => /^https?:\/\//i.test(href) ? href.replace(/&amp;/g, '&') : `https://${host}${href.startsWith('/') ? '' : '/'}${href.replace(/&amp;/g, '&')}`;
// "AE-Dubai" (iCIMS) -> "Dubai, AE"; a slug "Saudi-Arabia-Audit-..." keeps its words
const csIsoLoc = s => clean(String(s || '').split(/\s*\|\s*|;\s*/).map(x => { const m = x.trim().match(/^([A-Z]{2})-(.+)$/); return m ? `${m[2].replace(/-/g, ' ')}, ${m[1]}` : x; }).join('; '));
const CS_BLOCKED = 'CS_BLOCKED: ';
// score-v29: today's browser run (the Browser Jobs node); { ok: false, why } when there is none
const csBrowser = () => { try { const j = $('Browser Jobs').first().json || {}; return j.browser ? { ok: true, ...j.browser } : { ok: false, why: j.why || 'no browser run' }; } catch (e) { return { ok: false, why: 'no browser run' }; } };

// schema.org JobPosting in a job page (what Google for Jobs reads)
const csJsonLd = html => {
  for (const m of String(html || '').matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1].trim()); const jp = [].concat(j, j['@graph'] || []).flat().find(x => x && [].concat(x['@type']).includes('JobPosting')); if (jp) return jp; } catch (e) {}
  }
  return null;
};
const csFromLd = (jp, p) => {
  const locs = [].concat(jp.jobLocation || []).map(l => { const a = (l && l.address) || {}; return [a.addressLocality, a.addressRegion, typeof a.addressCountry === 'object' ? (a.addressCountry || {}).name : a.addressCountry].filter(x => x && !/^(unavailable|n\/a|none)$/i.test(String(x).trim())).join(', '); });
  const remote = /telecommute/i.test(String(jp.jobLocationType || ''));
  const reqLocs = [].concat(jp.applicantLocationRequirements || []).map(x => (x && x.name) || '').filter(Boolean);
  const ms = csMs(jp.datePosted);
  if (jp.title && !p.title) p.title = clean(stripHtml(jp.title));
  const loc = clean([...locs, ...reqLocs, remote ? 'Remote' : ''].filter(Boolean).join('; '));
  if (loc) p.location = loc;
  p.remote = p.remote || remote;
  if (ms != null) Object.assign(p, { posted_ms: ms, date_source: `${p.platform}.datePosted (schema.org)`, date_trusted: true });
  if (jp.description) { p.description = stripHtml(jp.description).slice(0, 6000); p.raw = String(jp.description); }
  if (jp.identifier && !p.id) p.id = String((jp.identifier || {}).value || jp.identifier);
  if (jp.baseSalary && !p.salary) p.salary = ldPay(jp.baseSalary);   // score-v32
  return p;
};
const csPageDetail = async (get, p) => {
  const html = String(await get(p.page_url || p.url, { text: true }));
  const jp = csJsonLd(html);
  if (jp) return csFromLd(jp, p);
  const dp = (html.match(/itemprop=["']datePosted["'][^>]*content=["']([^"']+)/i) || [])[1], ms = csMs(dp);
  if (ms != null) Object.assign(p, { posted_ms: ms, date_source: `${p.platform}.datePosted (page)`, date_trusted: true });
  const d = (html.match(/itemprop=["']description["'][^>]*>([\s\S]{200,60000}?)<\/(?:div|span|section)>\s*<\/(?:div|span|section)>/i) || [])[1];
  if (d) { p.description = stripHtml(d).slice(0, 6000); p.raw = d; }
  return p;
};

// one request: paced per host, honest User-Agent, a small timeout; a block or bot check throws CS_BLOCKED
const careersGet = raw => {
  const last = {}, stats = { requests: 0 };
  const get = async (url, o = {}) => {
    const host = hostOfUrl(url);
    const wait = (last[host] || 0) + (CSX.pause_ms || 0) - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last[host] = Date.now(); stats.requests++;
    const target = CSX.proxy ? `${CSX.proxy}/${url.replace(/^https?:\/\//i, '')}` : url;
    let res;
    try {
      res = await raw({ url: target, method: o.method || 'GET', ...(o.body ? { body: o.body, json: true } : {}),
        headers: { 'User-Agent': CSX.user_agent, Accept: o.text ? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' : 'application/json,text/html;q=0.9,*/*;q=0.8', ...(o.body ? { 'Content-Type': 'application/json' } : {}), ...(o.headers || {}) },
        timeout: (CSX.timeout_s || 20) * 1000, returnFullResponse: true, ignoreHttpStatusErrors: true });
    } catch (e) { throw new Error(`${host}: ${clean(e.message || e).slice(0, 80)}`); }
    const status = res.statusCode || 0, body = res.body;
    const text = typeof body === 'string' ? body : (typeof Buffer !== 'undefined' && Buffer.isBuffer(body)) ? body.toString('utf8') : '';
    if ([403, 429].includes(status) || (status === 503 && /captcha|challenge|cf-|just a moment/i.test(text))
      || /<title>\s*(just a moment|attention required|access denied|are you a robot|security check)/i.test(text.slice(0, 5000)))
      throw new Error(`${CS_BLOCKED}${host}: bot check or block (HTTP ${status})`);
    if (status === 401 || /<title>[^<]{0,60}\b(sign[ -]?in|log[ -]?in)\b/i.test(text.slice(0, 5000))) throw new Error(`${CS_BLOCKED}${host}: asks to sign in (HTTP ${status})`);   // a sign-in page, often after a redirect
    if (status >= 400) throw new Error(`${host}: HTTP ${status}`);
    if (o.text) return text || (typeof body === 'object' ? JSON.stringify(body) : String(body || ''));
    if (text && /^\s*[{[]/.test(text)) { try { return JSON.parse(text); } catch (e) {} }
    return body;
  };
  get.stats = stats;
  return get;
};

const CAREERS_READERS = {
  // Workday: the JSON its own job search uses; one country facet value at a time (each of your markets the site lists)
  workday: {
    base(s) { const [tw, site] = String(s.board).split('/'); const [tenant, wd] = tw.split('.'); const host = `${tenant}.${wd}.myworkdayjobs.com`; return { host, site, api: `https://${host}/wday/cxs/${tenant}/${site}` }; },
    async list(s, get) {
      const { host, site, api } = this.base(s), N = Math.min(CSX.page_size || 20, 20);
      const page = (offset, facets) => get(`${api}/jobs`, { method: 'POST', body: { appliedFacets: facets, limit: N, offset, searchText: s.only || '' } });   // a shared group site: search for the company
      const first = await page(0, {});
      const flat = [], walk = fs => (fs || []).forEach(f => { if ((f.values || []).some(v => v.facetParameter)) walk(f.values); else if (f.facetParameter) flat.push(f); });
      walk(first.facets);
      const facet = flat.map(f => ({ param: f.facetParameter, named: /country/i.test(`${f.facetParameter} ${f.descriptor || ''}`), hits: (f.values || []).map(v => ({ id: v.id, name: clean(v.descriptor), market: csCountryOf(v.descriptor) })) }))
        .filter(f => f.named || f.hits.some(h => /^(united states of america|united states|india|germany|france)$/i.test(h.name))).sort((a, b) => b.named - a.named)[0];
      const groups = facet ? facet.hits.filter(h => h.market).map(h => ({ facets: { [facet.param]: [h.id] }, country: h.name })) : [{ facets: {}, country: '' }];
      const out = [];
      for (const g of groups) {
        let r = facet ? await page(0, g.facets) : first;
        for (let pg = 0; ; pg++) {
          const jobs = r.jobPostings || [];
          for (const j of jobs) {
            const d = csDays(j.postedOn), path = j.externalPath || '', loc = clean(j.locationsText);
            const id = (j.bulletFields || []).find(b => /\d/.test(b) && !/\s/.test(b)) || path.split('_').pop();
            out.push({ id: String(id), title: clean(j.title), url: `https://${host}/${site}${path}`, path,
              location: g.country && !lc(loc).includes(lc(g.country)) ? clean(/^\d+ locations?$/i.test(loc) ? g.country : `${loc}, ${g.country}`) : loc, remote: /remote/i.test(loc),
              posted_ms: d == null ? null : csDayMs(d), date_source: d == null ? 'none' : `workday.postedOn ("${clean(j.postedOn)}", to the day)`, date_trusted: d != null && d < 30 });
          }
          if (jobs.length < N || pg + 1 >= (CSX.max_pages || 5) || (jobs.length && jobs.every(j => (csDays(j.postedOn) ?? 0) > CFG.freshness_days + 1))) break;
          r = await page((pg + 1) * N, g.facets);
        }
      }
      return out;
    },
    async detail(s, get, p) {
      const { api } = this.base(s);
      const d = ((await get(`${api}${p.path}`)) || {}).jobPostingInfo || {};
      const st = csMs(d.startDate);
      if (st != null) Object.assign(p, { posted_ms: st, date_source: 'workday.startDate', date_trusted: true });
      const country = ((d.jobRequisitionLocation || {}).country || d.country || {}).descriptor || '';
      const loc = clean([d.location, ...(d.additionalLocations || [])].filter(Boolean).join('; '));
      if (loc) p.location = clean(loc + (country && !lc(loc).includes(lc(country)) ? ', ' + country : ''));
      p.remote = p.remote || /remote/i.test(d.remoteType || '');
      if (d.jobDescription) { p.description = stripHtml(d.jobDescription).slice(0, 6000); p.raw = d.jobDescription; }
      if (d.externalUrl) p.url = d.externalUrl;
    }
  },
  // Oracle Recruiting Cloud: the candidate site's REST data, newest first, one country at a time
  oracle: {
    async list(s, get) {
      const [host, siteNo] = String(s.board).split('|'), N = Math.min(CSX.page_size || 20, 25);
      const base = `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${siteNo},facetsList=LOCATIONS`;
      const first = (((await get(`${base},limit=1,offset=0`)) || {}).items || [])[0] || {};
      // one country at a time when the site's place list names your markets; otherwise the newest postings everywhere
      const facets = first.locationsFacet || [], countries = facets.filter(l => csCountryOf(l.Name));
      const out = [];
      for (const c of countries.length || !facets.length ? countries : [{ Id: '' }]) for (let pg = 0; pg < (CSX.max_pages || 5); pg++) {
        const it = (((await get(`${base},limit=${N},offset=${pg * N},sortBy=POSTING_DATES_DESC${c.Id ? ',selectedLocationsFacet=' + c.Id : ''}`)) || {}).items || [])[0] || {};
        const reqs = it.requisitionList || [];
        for (const j of reqs) { const ms = csMs(j.PostedDate);
          out.push({ id: String(j.Id), title: clean(j.Title), url: `https://${host}/hcmUI/CandidateExperience/en/sites/${siteNo}/job/${j.Id}`,
            location: clean([j.PrimaryLocation, ...((j.secondaryLocations || []).map(x => x.Name))].filter(Boolean).join('; ')), remote: /remote/i.test(j.WorkplaceType || ''),
            posted_ms: ms, date_source: ms != null ? 'oracle.PostedDate' : 'none', date_trusted: ms != null, description: clean(j.ShortDescriptionStr || '') }); }
        if (reqs.length < N || !csFresh(csMs((reqs[reqs.length - 1] || {}).PostedDate))) break;
      }
      return out;
    },
    async detail(s, get, p) {
      const [host, siteNo] = String(s.board).split('|');
      const d = (((await get(`https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22${p.id}%22,siteNumber=${siteNo}`)) || {}).items || [])[0] || {};
      const html = [d.ExternalDescriptionStr, d.ExternalResponsibilitiesStr, d.ExternalQualificationsStr].filter(Boolean).join(' ');
      if (html) { p.description = stripHtml(html).slice(0, 6000); p.raw = html; }
      const ms = csMs(d.ExternalPostedStartDate);
      if (ms != null) Object.assign(p, { posted_ms: ms, date_source: 'oracle.ExternalPostedStartDate', date_trusted: true });
    }
  },
  // SAP SuccessFactors. Career site (board = its host): the search page, newest first, filtered by country.
  // Classic site (board = "careerN.successfactors.xx|company"): the public XML job feed (titles, dates, descriptions).
  successfactors: {
    async list(s, get) {
      if (String(s.board).includes('|')) {
        const [host, co] = String(s.board).split('|');
        const xml = String(await get(`https://${host}/career?company=${encodeURIComponent(co)}&career_ns=job_listing_summary&resultType=XML`, { text: true }));
        const tag = (j, t) => clean(stripHtml(((j.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`)) || [])[1]) || ''));
        const jobs = xml.split('<Job>').slice(1), dmy = csSlashDmy(jobs.map(j => tag(j, 'Posted-Date')));   // score-v29: "17/09/2026" is day first
        return jobs.map(j => {
          const id = tag(j, 'ReqId'), ms = csSlashMs(tag(j, 'Posted-Date'), dmy), raw = ((j.match(/<Job-Description><!\[CDATA\[([\s\S]*?)\]\]><\/Job-Description>/) || [])[1]) || '';
          const desc = stripHtml(raw);
          // the classic feed has no place field: a "Location:" line, else the opening words (they usually name the place)
          const loc = clean((desc.match(/\b(?:Location|Locations|Based in|Office)\s*:\s*([^.\n]{3,80})/i) || [])[1] || desc.slice(0, 100));
          return { id, title: tag(j, 'JobTitle'), url: `https://${host}/career?company=${encodeURIComponent(co)}&career_ns=job_listing&career_job_req_id=${id}`, location: loc, remote: /\bremote\b/i.test(loc),
            posted_ms: ms, date_source: ms != null ? 'successfactors.Posted-Date' : 'none', date_trusted: ms != null, description: desc.slice(0, 6000), raw, has_detail: true };
        }).filter(p => p.id && p.title);
      }
      const host = s.board, out = [], N = 25;
      const codes = csMarkets().map(([m]) => (CSX.iso2 || {})[m]).filter(Boolean);
      for (const cc of codes.length ? codes : ['']) for (let pg = 0; pg < (CSX.max_pages || 5); pg++) {
        const html = String(await get(`https://${host}/search/?q=&sortColumn=referencedate&sortDirection=desc&startrow=${pg * N}${cc ? '&optionsFacetsDD_country=' + cc : ''}`, { text: true }));
        // a site whose search fills its list by script (tile layout): its sitemap and job pages instead
        if (!/data-row/i.test(html) && !out.length && cc === codes[0] && pg === 0) return csOwnList({ ...s, page: '' }, get);
        const rows = html.split(/<tr[^>]+class="[^"]*data-row/i).slice(1);
        for (const row of rows) {
          const a = row.match(/<a[^>]+href="([^"]+)"[^>]*class="[^"]*jobTitle-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i) || row.match(/<a[^>]+class="[^"]*jobTitle-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
          if (!a) continue;
          const url = csAbs(a[1], host), loc = csAttr((row.match(/class="[^"]*jobLocation[^"]*"[^>]*>([\s\S]*?)<\/span>/i) || [])[1]);
          const ms = csMs(csAttr((row.match(/class="[^"]*jobDate[^"]*"[^>]*>([\s\S]*?)<\/span>/i) || [])[1]));
          out.push({ id: (url.match(/\/(\d{5,})\/?(?:[?#]|$)/) || [])[1] || url, title: csAttr(a[2]), url, location: loc, remote: /remote/i.test(loc),
            posted_ms: ms, date_source: ms != null ? 'successfactors.jobDate' : 'none', date_trusted: ms != null });
        }
        if (rows.length < N || (out.length && out[out.length - 1].posted_ms != null && !csFresh(out[out.length - 1].posted_ms))) break;
      }
      return out;
    },
    async detail(s, get, p) { if (!p.has_detail) await csPageDetail(get, p); }
  },
  // Phenom: the same search data its own page asks for, filtered to your markets' countries
  phenom: {
    async list(s, get) {
      const host = String(s.board).split('/')[0];
      const start = s.page && hostOfUrl(s.page) === host ? s.page : `https://${host}/`;
      const html = String(await get(start, { text: true }));
      const loc = (String(s.board).match(/^[^/]+\/([a-z]{2,8}\/[a-z]{2})$/i) || [])[1] || (start.match(/^https?:\/\/[^/]+\/([a-z]{2,8}\/[a-z]{2})(?:\/|$)/i) || [])[1]
        || (html.match(/"(?:rootPath|baseUrl|siteBaseUrl)"\s*:\s*"[^"]*?\/([a-z]{2,8}\/[a-z]{2})\/?"/i) || [])[1] || 'global/en';
      const refNum = (html.match(/"refNum"\s*:\s*"([^"]+)"/) || [])[1] || '';
      const lang = (html.match(/"locale"\s*:\s*"([a-z]{2}_[a-z]{2})"/i) || [])[1] || 'en_us';
      const names = csMarkets().flatMap(([, n]) => n), N = 50, out = [];
      for (let pg = 0; pg < (CSX.max_pages || 5); pg++) {
        const r = await get(`https://${host}/widgets`, { method: 'POST', body: { lang: lc(lang), deviceType: 'desktop', country: loc.split('/')[0], pageName: 'search-results', ddoKey: 'refineSearch',
          sortBy: 'Most recent', subsearch: '', from: pg * N, jobs: true, counts: true, all_fields: ['country'], size: N, clearAll: false, jdsource: 'facets', isSliderEnable: false,
          pageId: 'page20', siteType: 'external', keywords: '', global: true, selected_fields: { country: names }, refNum, locationData: {} } });
        const jobs = (((r || {}).refineSearch || {}).data || {}).jobs || [];
        for (const j of jobs) { const ms = csMs(j.postedDate), id = String(j.jobId || j.reqId || '');
          out.push({ id, title: clean(j.title), url: `https://${host}/${loc}/job/${encodeURIComponent(id)}`, apply: j.applyUrl || '',
            location: clean(j.cityStateCountry || j.location || [j.city, j.country].filter(Boolean).join(', ')), remote: /remote/i.test(`${j.location || ''} ${j.workplaceType || ''}`),
            posted_ms: ms, date_source: ms != null ? 'phenom.postedDate' : 'none', date_trusted: ms != null, description: clean(j.descriptionTeaser || '') }); }
        if (jobs.length < N) break;
      }
      return out;
    },
    async detail(s, get, p) {
      const html = String(await get(p.url, { text: true }));
      const jp = csJsonLd(html);
      if (jp) return csFromLd(jp, p);
      const m = html.match(/"description"\s*:\s*"((?:[^"\\]|\\.){200,})"/);
      if (m) { try { const d = JSON.parse('"' + m[1] + '"'); p.description = stripHtml(d).slice(0, 6000); p.raw = d; } catch (e) {} }
    }
  },
  // Eightfold careers portal (board = "host|company domain"): the JSON its own search uses, by country
  eightfold: {
    async list(s, get) {
      const [host, domain] = String(s.board).split('|'), N = 10, out = [];
      const names = csMarkets().map(([, n]) => n[0]);
      for (const c of names) for (let pg = 0; pg < (CSX.max_pages || 5); pg++) {
        const r = await get(`https://${host}/api/apply/v2/jobs?domain=${encodeURIComponent(domain || '')}&start=${pg * N}&num=${N}&location=${encodeURIComponent(c)}&sort_by=timestamp`) || {};
        const jobs = (r.positions || []).filter(j => lc(j.location || (j.locations || []).join(' ')).includes(lc(c)));
        for (const j of jobs) { const ms = csMs(j.t_create);
          out.push({ id: String(j.id), req_id: String(j.ats_job_id || ''), ef_id: j.id, title: clean(j.name), url: j.canonicalPositionUrl || `https://${host}/careers/job/${j.id}`,
            location: clean((j.locations || [j.location]).filter(Boolean).join('; ')), remote: /remote/i.test(`${j.location} ${j.work_location_option || ''}`),
            posted_ms: ms, date_source: ms != null ? 'eightfold.t_create (created)' : 'none', date_trusted: ms != null, description: stripHtml(j.job_description || '').slice(0, 6000) }); }
        if ((r.positions || []).length < N) break;
      }
      return out;
    },
    async detail(s, get, p) {
      const [host, domain] = String(s.board).split('|');
      const d = await get(`https://${host}/api/apply/v2/jobs/${p.ef_id}?domain=${encodeURIComponent(domain || '')}`) || {};
      if (d.job_description) { p.description = stripHtml(d.job_description).slice(0, 6000); p.raw = d.job_description; }
    }
  },
  // iCIMS: the job search pages (no dates there); a job page's schema.org data gives the date and text
  icims: {
    async list(s, get) {
      const host = s.board, out = [];
      for (let pg = 0; pg < (CSX.max_pages || 5); pg++) {
        const html = String(await get(`https://${host}/jobs/search?ss=1&in_iframe=1&pr=${pg}`, { text: true }));
        const cards = html.split(/class="iCIMS_JobCardItem/i).slice(1);
        for (const c of cards) {
          const a = c.match(/<a[^>]+href="([^"]+\/jobs\/(\d+)\/[^"]*)"[^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/i);
          if (!a) continue;
          const loc = csIsoLoc(csAttr((c.match(/Job Locations?<\/span>[\s\S]*?<dd[^>]*>([\s\S]*?)<\/dd>/i) || [])[1]));
          const u = csAbs(a[1], host);
          out.push({ id: a[2], title: csAttr(a[3]), url: u.replace(/[?&]in_iframe=1/, ''), page_url: u, location: loc, remote: /remote/i.test(loc), posted_ms: null, date_source: 'none', date_trusted: false });
        }
        const pages = Number((html.match(/Page\s+\d+\s+of\s+(\d+)/i) || [])[1] || 1);
        if (!cards.length || pg + 1 >= pages) break;
      }
      return out;
    },
    async detail(s, get, p) { await csPageDetail(get, p); }
  },
  // Teamtailor: the site's public RSS feed (title, date, places, remote status and the full text in one request)
  teamtailor: {
    async list(s, get) {
      const xml = String(await get(`https://${s.board}/jobs.rss`, { text: true }));
      const tag = (x, t) => ((x.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`)) || [])[1] || '');
      return xml.split('<item>').slice(1).map(it => {
        const link = clean(tag(it, 'link')), ms = csMs(tag(it, 'pubDate'));
        const locs = [...it.matchAll(/<tt:location>([\s\S]*?)<\/tt:location>/g)].map(m => [tag(m[1], 'tt:city'), tag(m[1], 'tt:country')].filter(Boolean).join(', '));
        const raw = tag(it, 'description').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
        const remote = /fully/i.test(tag(it, 'remoteStatus'));
        return { id: (link.match(/\/jobs\/(\d+)/) || [])[1] || link, title: csAttr(tag(it, 'title')), url: link, location: clean([...locs, remote ? 'Remote' : ''].filter(Boolean).join('; ')), remote,
          posted_ms: ms, date_source: ms != null ? 'teamtailor.pubDate' : 'none', date_trusted: ms != null, description: stripHtml(raw).slice(0, 6000), raw, has_detail: true };
      }).filter(p => p.title);
    },
    async detail() {}
  },
  // Recruitee: the public offers feed (board = the careers host: a custom domain, or "<slug>" for <slug>.recruitee.com)
  recruitee: {
    async list(s, get) {
      const host = /\./.test(s.board) ? s.board : `${s.board}.recruitee.com`;
      const r = await get(`https://${host}/api/offers/`) || {};
      return (r.offers || []).filter(o => !o.status || o.status === 'published').map(o => {
        const ms = csMs(o.published_at), raw = [o.description, o.requirements].filter(Boolean).join('<br>');
        const remote = o.remote === true || String(o.remote) === 'True';
        return { id: String(o.id), title: clean(o.title), url: clean(o.careers_url) || `https://${host}/o/${o.slug}`, location: clean([o.location || [o.city, o.country].filter(Boolean).join(', '), remote ? 'Remote' : ''].filter(Boolean).join('; ')), remote,
          posted_ms: ms, date_source: ms != null ? 'recruitee.published_at' : 'none', date_trusted: ms != null, description: stripHtml(raw).slice(0, 6000), raw, has_detail: true };
      }).filter(p => p.title);
    },
    async detail() {}
  },
  // Avature: the search's own RSS feed (board = "host/site path"); the place is in the job's link
  avature: {
    async list(s, get) {
      const [host, ...rest] = String(s.board).split('/'), path = rest.join('/') || 'careers', N = 20, out = [];
      for (let pg = 0; pg < (CSX.max_pages || 5); pg++) {
        const xml = String(await get(`https://${host}/${path}/SearchJobs/feed/?jobRecordsPerPage=${N}&jobOffset=${pg * N}`, { text: true }));
        const items = xml.split(/<item>/).slice(1), before = out.length;
        for (const it of items) {
          const link = clean(((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1]) || ''), ms = csMs(((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]) || '');
          const slug = decodeURIComponent((link.match(/\/(?:JobDetail|PipelineDetail)\/([^/]+)\//) || [])[1] || '').replace(/-/g, ' ');
          out.push({ id: (link.match(/\/(\d+)\/?$/) || [])[1] || link, title: csAttr((it.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/) || [])[1]), url: link,
            location: slug, location_from: 'link', remote: /\bremote\b/i.test(slug), posted_ms: ms, date_source: ms != null ? 'avature.pubDate' : 'none', date_trusted: ms != null });
        }
        if (items.length < N || out.slice(before).every(p => out.slice(0, before).some(q => q.id === p.id))) break;   // some feeds ignore the offset
      }
      return out;
    },
    async detail(s, get, p) { await csPageDetail(get, p); }
  },
  // Amazon: amazon.jobs' own search data, newest first, in your markets' countries
  amazon: {
    async list(s, get) {
      const codes = csMarkets().map(([m]) => (CSX.iso3 || {})[m]).filter(Boolean), N = 100, out = [];
      const cc = codes.map(c => `normalized_country_code%5B%5D=${c}`).join('&');
      for (let pg = 0; pg < (CSX.max_pages || 5); pg++) {
        const r = await get(`https://www.amazon.jobs/en/search.json?${cc}&result_limit=${N}&offset=${pg * N}&sort=recent`) || {};
        const jobs = r.jobs || [];
        for (const j of jobs) { const ms = csMs(j.posted_date), raw = [j.description, j.basic_qualifications && 'Basic qualifications: ' + j.basic_qualifications, j.preferred_qualifications && 'Preferred qualifications: ' + j.preferred_qualifications].filter(Boolean).join('<br>');
          out.push({ id: String(j.id_icims || j.id), title: clean(j.title), url: `https://www.amazon.jobs${j.job_path || ''}`, location: clean(j.normalized_location || j.location), remote: /virtual|remote/i.test(`${j.location} ${j.normalized_location}`),
            posted_ms: ms, date_source: ms != null ? 'amazon.posted_date' : 'none', date_trusted: ms != null, description: stripHtml(raw).slice(0, 6000), raw, entity: clean(j.company_name), has_detail: true }); }
        if (jobs.length < N || jobs.every(j => !csFresh(csMs(j.posted_date)))) break;
      }
      return out;
    },
    async detail() {}
  },
  // ---- Batch F (score-v29): eight more systems, each read through the public data its own careers page uses ----
  // BambooHR (board = the company's slug): the job list JSON; a job's own JSON gives its date and text
  bamboohr: {
    async list(s, get) {
      const r = await get(`https://${s.board}.bamboohr.com/careers/list`) || {};
      if (!Array.isArray(r.result)) throw new Error(`${s.board}.bamboohr.com: no job list`);
      return r.result.map(j => { const L = j.location || {}, A = j.atsLocation || {}, remote = j.isRemote === true || String(j.locationType) === '1';
        return { id: String(j.id), title: clean(j.jobOpeningName), url: `https://${s.board}.bamboohr.com/careers/${j.id}`,
          location: clean([[L.city || A.city, L.state || A.state, A.country].filter(Boolean).join(', '), remote ? 'Remote' : ''].filter(Boolean).join('; ')), remote,
          posted_ms: null, date_source: 'none', date_trusted: false }; });
    },
    async detail(s, get, p) {
      const d = (((await get(`https://${s.board}.bamboohr.com/careers/${p.id}/detail`)) || {}).result || {}).jobOpening || {};
      const ms = csMs(d.datePosted);
      if (ms != null) Object.assign(p, { posted_ms: ms, date_source: 'bamboohr.datePosted', date_trusted: true });
      const L = d.location || {};
      if (L.addressCountry && !lc(p.location).includes(lc(L.addressCountry))) p.location = clean([p.location, L.addressCountry].filter(Boolean).join(', '));
      if (d.description) { p.description = stripHtml(d.description).slice(0, 6000); p.raw = d.description; }
    }
  },
  // Breezy HR (board = slug): the public JSON list (dates and places); the job page has the text
  breezy: {
    async list(s, get) {
      const r = await get(`https://${s.board}.breezy.hr/json`);
      if (!Array.isArray(r)) throw new Error(`${s.board}.breezy.hr: no job list`);
      return r.map(j => { const L = j.location || {}, ms = csMs(j.published_date), remote = L.is_remote === true;
        const loc = clean([...new Set([L.name, ...((j.locations || []).map(x => x && x.name))].filter(Boolean))].join('; ') + (L.country && L.country.name && !String(L.name || '').includes(L.country.name) ? ', ' + L.country.name : ''));
        return { id: String(j.id), title: clean(j.name), url: j.url || `https://${s.board}.breezy.hr/p/${j.friendly_id}`, location: clean([loc, remote ? 'Remote' : ''].filter(Boolean).join('; ')), remote,
          posted_ms: ms, date_source: ms != null ? 'breezy.published_date' : 'none', date_trusted: ms != null }; });
    },
    async detail(s, get, p) {
      const html = String(await get(p.url, { text: true }));
      const jp = csJsonLd(html); if (jp) return csFromLd(jp, p);
      const d = (html.match(/<div[^>]+class="[^"]*\bdescription\b[^"]*"[^>]*>([\s\S]{100,60000}?)<\/div>\s*(?:<\/div>|<div[^>]+class="[^"]*apply)/i) || [])[1];
      if (d) { p.description = stripHtml(d).slice(0, 6000); p.raw = d; }
    }
  },
  // Zoho Recruit (board = the careers host): the job list is in the careers page itself (no dates: the board check dates a
  // posting by the day it first sees it); the job page builds its text by script, so only its short summary is read
  zoho: {
    async list(s, get) {
      const html = String(await get(`https://${s.board}/jobs/Careers`, { text: true }));
      const m = html.match(/<input[^>]*value="(\[\{[^"]*)"[^>]*id="jobs"/) || html.match(/id="jobs"[^>]*value="(\[\{[^"]*)"/);
      if (!m) throw new Error(`${s.board}: no job list in the page`);
      let jobs = []; try { jobs = JSON.parse(m[1].replace(/&#34;/g, '"').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'")); } catch (e) { throw new Error(`${s.board}: job list could not be read`); }
      return jobs.filter(j => String(j.Publish) !== 'false').map(j => { const remote = String(j.Remote_Job) === 'true';
        const loc = clean([j.City, j.State, j.Country].filter(x => x && String(x) !== 'None' && String(x) !== 'null').join(', '));
        return { id: String(j.id), title: clean(j.Posting_Title || j.Job_Opening_Name), url: `https://${s.board}/jobs/Careers/${j.id}`, location: clean([loc, remote ? 'Remote' : ''].filter(Boolean).join('; ')), remote,
          posted_ms: null, date_source: 'none', date_trusted: false }; });
    },
    async detail(s, get, p) {
      const html = String(await get(p.url, { text: true }));
      const jp = csJsonLd(html); if (jp) return csFromLd(jp, p);
      const esc = (html.match(/Job_Description\\+x22:\\+x22([\s\S]{40,200000}?)\\+x22,\\+x22/) || [])[1];   // the page's own data, escaped twice
      if (esc) { const d = esc.replace(/\\+x22/g, '"').replace(/\\+x26/g, '&').replace(/\\+x27/g, "'").replace(/\\+[nrt]/g, ' ').replace(/\\+\//g, '/').replace(/\\+(.)/g, '$1'); p.description = stripHtml(d).slice(0, 6000); p.raw = d; return; }
      const d = (html.match(/<meta[^>]+(?:property="og:description"|name="description")[^>]+content="([^"]{40,})"/i) || [])[1];
      if (d) p.description = csAttr(d).slice(0, 6000);
    }
  },
  // Personio (board = slug): the public XML feed (dates, offices and the full text)
  personio: {
    async list(s, get) {
      const xml = String(await get(`https://${s.board}.jobs.personio.de/xml?language=en`, { text: true }));
      if (!/<position>/.test(xml) && !/workzag-jobs/.test(xml)) throw new Error(`${s.board}.jobs.personio.de: no job feed`);
      const tag = (x, t) => clean(stripHtml(((x.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`)) || [])[1]) || ''));
      return xml.split('<position>').slice(1).map(x => {
        const id = tag(x, 'id'), ms = csMs(tag(x, 'createdAt'));
        const offices = [tag(x, 'office'), ...[...x.matchAll(/<additionalOffice>([\s\S]*?)<\/additionalOffice>/g)].map(m => clean(stripHtml(m[1])))].filter(Boolean);
        const raw = [...x.matchAll(/<jobDescription>[\s\S]*?<name>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/name>[\s\S]*?<value>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/value>/g)].map(m => `<h3>${m[1]}</h3>${m[2]}`).join('');
        return { id, title: tag(x, 'name'), url: `https://${s.board}.jobs.personio.de/job/${id}`, location: clean(offices.join('; ')), remote: /remote/i.test(offices.join(' ')),
          posted_ms: ms, date_source: ms != null ? 'personio.createdAt' : 'none', date_trusted: ms != null, description: stripHtml(raw).slice(0, 6000), raw, has_detail: !!raw };
      }).filter(p => p.id && p.title);
    },
    async detail(s, get, p) { if (!p.has_detail) await csPageDetail(get, p); }
  },
  // JazzHR (board = slug): the job board page lists titles and places; a job page's schema.org data gives the date and text
  jazzhr: {
    async list(s, get) {
      const html = String(await get(`https://${s.board}.applytojob.com/apply`, { text: true }));
      if (/inactive career page/i.test(html.slice(0, 3000))) return [];
      return html.split(/<li[^>]+class=["'][^"']*list-group-item\b/i).slice(1).map(li => {
        const a = li.match(/<a[^>]+href=["']([^"']*\/apply\/([A-Za-z0-9]{6,})\/[^"']*)["'][^>]*>([\s\S]*?)<\/a>/i); if (!a) return null;
        const loc = csAttr((li.match(/fa-map-marker[^>]*><\/i>([\s\S]*?)<\/li>/i) || [])[1]);
        return { id: a[2], title: csAttr(a[3]), url: csAbs(a[1], `${s.board}.applytojob.com`), location: loc, remote: /remote/i.test(loc), posted_ms: null, date_source: 'none', date_trusted: false };
      }).filter(Boolean);
    },
    async detail(s, get, p) {
      const html = String(await get(p.url, { text: true }));
      const jp = csJsonLd(html); if (jp) csFromLd(jp, p);
      if (String(p.description || '').length < 200) {
        const d = (html.match(/id=["']job-description["'][^>]*>([\s\S]{100,80000}?)<\/div>\s*<\/div>/i) || [])[1];
        if (d) { p.description = stripHtml(d).slice(0, 6000); p.raw = d; }
      }
    }
  },
  // Jobvite (board = slug): the jobs page lists every opening with its place (no dates); the job page has the text
  jobvite: {
    async list(s, get) {
      const html = String(await get(`https://jobs.jobvite.com/${s.board}/jobs`, { text: true }));
      const out = [];
      for (const row of html.split(/<tr>/i).slice(1)) {
        const a = row.match(/class="jv-job-list-name"[\s\S]*?<a[^>]+href="([^"]*\/job\/([A-Za-z0-9]+))"[^>]*>([\s\S]*?)<\/a>/i); if (!a) continue;
        const loc = csAttr((row.match(/class="jv-job-list-location"[^>]*>([\s\S]*?)<\/td>/i) || [])[1]);
        out.push({ id: a[2], title: csAttr(a[3]), url: csAbs(a[1], 'jobs.jobvite.com'), location: loc, remote: /remote/i.test(loc), posted_ms: null, date_source: 'none', date_trusted: false });
      }
      return out;
    },
    async detail(s, get, p) {
      const html = String(await get(p.url, { text: true }));
      const jp = csJsonLd(html); if (jp) return csFromLd(jp, p);
      const d = (html.match(/<div[^>]+class="jv-job-detail-description"[^>]*>([\s\S]{100,80000}?)<\/div>\s*<div[^>]+class="jv-job-detail-(?:bottom|apply)/i) || html.match(/<div[^>]+class="jv-job-detail-description"[^>]*>([\s\S]{100,40000}?)<\/div>/i) || [])[1];
      if (d) { p.description = stripHtml(d).slice(0, 6000); p.raw = d; }
    }
  },
  // Oracle Taleo (board = "host|career section"): the section's own search data (title, places, posting date), a few pages
  taleo: {
    async list(s, get) {
      const [host, sec] = String(s.board).split('|');
      const page = String(await get(`https://${host}/careersection/${sec}/jobsearch.ftl?lang=en`, { text: true }));
      if (/<title>\s*Career Section Unavailable/i.test(page)) throw new Error(`${host}/${sec}: career section unavailable`);
      const portal = (page.match(/portal=(\d+)/) || [])[1];
      if (!portal) throw new Error(`${host}/${sec}: no portal number in the page`);
      const body = pg => ({ multilineEnabled: false, sortingSelection: { sortBySelectionParam: '3', ascendingSortingOrder: 'false' }, fieldData: { fields: { KEYWORD: '', LOCATION: '' }, valid: true },
        filterSelectionParam: { searchFilterSelections: [] }, advancedSearchFiltersSelectionParam: { searchFilterSelections: [] }, pageNo: pg });
      const rows = [];
      for (let pg = 1; pg <= (CSX.max_pages || 5); pg++) {
        const r = await get(`https://${host}/careersection/rest/jobboard/searchjobs?lang=en&portal=${portal}`, { method: 'POST', body: body(pg), headers: { tz: 'GMT+00:00', tzname: 'UTC' } }) || {};
        const list = r.requisitionList || [];
        rows.push(...list);
        const P = r.pagingData || {};
        if (!list.length || pg * (P.pageSize || 25) >= (P.totalCount || 0)) break;
      }
      // the date column: "Nov 18, 2026" or day/month/year (a first part over 12 anywhere on the page means day first)
      const dmy = rows.some(j => (j.column || []).some(c => { const m = String(c).match(/^(\d{1,2})\/(\d{1,2})\/\d{4}$/); return m && +m[1] > 12; }))
        || !rows.some(j => (j.column || []).some(c => { const m = String(c).match(/^(\d{1,2})\/(\d{1,2})\/\d{4}$/); return m && +m[2] > 12; }));
      const dateOf = c => { const m = String(c).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return dmy ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : Date.UTC(+m[3], +m[1] - 1, +m[2]);
        return /^[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}$/.test(String(c).trim()) ? csMs(c) : null; };
      return rows.map(j => {
        const cols = j.column || [], li = j.locationsColumns || [];
        let locs = li.map(i => { try { return JSON.parse(cols[i]); } catch (e) { return [cols[i]]; } }).flat().filter(Boolean);
        const ms = cols.map(dateOf).find(x => x != null);
        if (!locs.length) locs = cols.filter((c, i) => i !== (j.linkedColumn || 0) && dateOf(c) == null && /[A-Za-z]/.test(c) && String(c).length < 80);
        const loc = clean(locs.map(x => String(x).replace(/-/g, ', ')).join('; '));
        return { id: String(j.contestNo || j.jobId), title: clean(cols[j.linkedColumn || 0]), url: `https://${host}/careersection/${sec}/jobdetail.ftl?job=${encodeURIComponent(j.contestNo || j.jobId)}&lang=en`,
          location: loc, remote: /remote/i.test(loc), posted_ms: ms == null ? null : ms, date_source: ms != null ? 'taleo.posted (list)' : 'none', date_trusted: ms != null };
      }).filter(p => p.title);
    },
    async detail(s, get, p) {   // the job page carries its text in a hidden field ("initialHistory"), parts split by !|!
      const html = String(await get(p.url, { text: true }));
      const v = (html.match(/id="initialHistory"\s+value="([^"]*)"/) || [])[1];
      const parts = String(v || '').split('!|!').map(x => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch (e) { return x; } });
      const d = parts.filter(x => /<(?:p|span|div|li|br)\b/i.test(x)).join('<br>');
      if (d) { p.description = clean(stripHtml(d.replace(/\\(.)/g, '$1')).replace(/!\*!/g, ' ')).slice(0, 6000); p.raw = d; return; }
      const jp = csJsonLd(html); if (jp) csFromLd(jp, p);
    }
  },
  // Talentera (board = the careers host): the job search page lists job links; a job page's schema.org data gives the rest
  talentera: {
    async list(s, get) {
      const host = s.board, links = [];
      for (let pg = 1; pg <= (CSX.max_pages || 5); pg++) {
        const html = String(await get(`https://${host}/en/job-search-results/${pg > 1 ? '?page=' + pg : ''}`, { text: true }));
        const add = [...html.matchAll(/href=["']([^"']*\/en\/jobs\/[^"'?#]*?-(\d{3,})\/?)["']/gi)].map(m => ({ u: csAbs(m[1], host), id: m[2] })).filter(x => !links.some(y => y.id === x.id));
        if (!add.length) break;
        links.push(...add);
      }
      return links.map(x => { let words = x.u.split('/en/jobs/')[1] || ''; try { words = decodeURIComponent(words); } catch (e) {}
        words = clean(words.replace(/-\d{3,}\/?$/, '').replace(/[-_]+/g, ' '));
        return { id: x.id, title: '', link_words: words, url: x.u, location: words, location_from: 'link', remote: /\bremote\b/i.test(words), posted_ms: null, date_source: 'none', date_trusted: false }; });
    },
    async detail(s, get, p) { await csPageDetail(get, p); }
  },
  // score-v29: a site read in a headless browser before the run (tools/browser_reader.mjs -> browser_jobs.json, passed on by
  // the Browser Jobs node). The board is the job list's address without https://. A blocked site stays blocked here too.
  browser: {
    async list(s) {
      const B = csBrowser();
      if (!B.ok) throw new Error(`browser file: ${B.why || 'not read'}`);
      const x = (B.sites || []).find(y => lc(y.board) === lc(s.board));
      if (!x) throw new Error(`${s.board}: not in today's browser run (it is added to browser_sites.json for the next one)`);
      if (x.status === 'blocked') throw new Error(`${CS_BLOCKED}${s.board}: ${x.note}`);
      if (x.status !== 'ok') throw new Error(`${s.board}: ${x.status} (${x.note})`);
      return (x.postings || []).map(p => ({ id: String(p.id || p.url), title: clean(p.title), url: p.url, location: clean(p.location), remote: !!p.remote,
        posted_ms: typeof p.posted_ms === 'number' ? p.posted_ms : null, date_source: p.posted_ms ? p.date_source || 'browser' : 'none', date_trusted: !!p.posted_ms,
        description: String(p.description || '').slice(0, 6000), raw: '', has_detail: !!p.description }));
    },
    async detail() {}   // the browser run already opened the job pages it could
  },
  // Radancy (TalentBrew) and other own sites: the site's sitemap or careers page lists job links; a job page's schema.org
  // JobPosting gives the title, place, date and text. The link's own words decide which pages are read.
  radancy: { list: (s, get, opt) => csOwnList(s, get, opt), detail: (s, get, p) => csPageDetail(get, p) },
  'own site (JobPosting)': { list: (s, get, opt) => csOwnList(s, get, opt), detail: (s, get, p) => csPageDetail(get, p) }
};
const csOwnList = async (s, get) => {
  const host = String(s.board).split('/')[0];
  const isJob = u => hostOfUrl(u).replace(/^www\./, '') === host.replace(/^www\./, '') && /\/(?:jobs?|vacanc(?:y|ies)|positions?|openings?|careers?\/(?:job|vacanc|position|opening))[-/][^?#]*\d{3,}|\/job\/[^/]+\/[^/]+/i.test(u);
  let links = [];
  // a board with a path is a listing page of its own (a group site filtered to one company): read it and its next pages,
  // never the whole site's sitemap
  const listPage = /\//.test(String(s.board)) ? 'https://' + s.board : '';
  if (listPage) for (let pg = 1; pg <= (CSX.list_pages || 15); pg++) {
    const html = String(await get(`${listPage}${listPage.includes('?') ? '&' : '?'}page=${pg}`, { text: true }));
    const add = [...html.matchAll(/href=["']([^"'#]+)["']/gi)].map(m => csAbs(m[1].replace(/&amp;/g, '&'), host)).filter(isJob).filter(u => !links.includes(u));
    if (!add.length) break;
    links.push(...add);
  }
  if (!listPage) try {
    const sm = String(await get(`https://${host}/sitemap.xml`, { text: true }));
    const locs = [...sm.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&'));
    links = locs.filter(isJob);
    if (!links.length) { const sub = locs.filter(u => /job|career|vacanc/i.test(u) && /\.xml/i.test(u)).slice(0, 2);
      for (const u of sub) { const x = String(await get(u, { text: true })); links.push(...[...x.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&')).filter(isJob)); } }
  } catch (e) { if (String(e.message).startsWith(CS_BLOCKED)) throw e; }
  if (!links.length && !listPage && s.page) {
    const html = String(await get(s.page, { text: true }));
    links = [...html.matchAll(/href=["']([^"'#]+)["']/gi)].map(m => csAbs(m[1], host)).filter(isJob);
  }
  // the link's words stand for the title until the page is read; places in the link let other markets' jobs be skipped
  const rows = [...new Set(links)].map(u => {
    let words = u.split(/[?#]/)[0].split('/').filter(Boolean).slice(2).join(' ');
    try { words = decodeURIComponent(words); } catch (e) {}
    words = clean(words.replace(/[-_+]/g, ' ').replace(/\b\d{3,}\b/g, ' ').replace(/^(?:[a-z]{2}(?:[ _][a-z]{2})? )?(?:jobs?|careers?|vacanc(?:y|ies)|positions?|openings?) /i, ''));
    const market = marketInfo(words, /\bremote\b/i.test(words)).market;
    return { id: (u.match(/(\d{4,})\/?(?:[?#]|$)/) || [])[1] || u, title: '', link_words: words, url: u, location: words, location_from: 'link', remote: /\bremote\b/i.test(words),
      posted_ms: null, date_source: 'none', date_trusted: false, link_market: market };
  }).filter(p => p.link_market !== 'Other');
  rows.sort((a, b) => !!b.link_market - !!a.link_market);
  return rows.slice(0, CSX.own_site_links || 400);
};

// readCareers(site, get, opt): site = { platform, board, page }; opt.want(p) picks the postings whose job page is read
// (research: titles on your tracks, at most max_details; board check: new ones only). Returns { status, postings, note }.
const readCareers = async (site, get, opt = {}) => {
  const R = CAREERS_READERS[site.platform];
  if (!R) return { status: 'no reader', postings: [], note: `${site.platform}: no reader` };
  try {
    const seen = new Set(), list = [];
    const only = site.only ? normName(site.only) : '';   // a shared group site: only postings whose title names the company
    for (const p of await R.list(site, get, opt)) { p.platform = site.platform; const k = String(p.id || p.url); if (seen.has(k)) continue; seen.add(k);
      if (only && !normName(p.title || p.link_words || '').includes(only)) continue; list.push(p); }
    let details = 0, failed = 0;
    if (opt.want) for (const p of list.filter(opt.want).slice(0, opt.max_details ?? CSX.max_details ?? 10)) {
      try { await R.detail(site, get, p); details++; p.detail_read = true; } catch (e) { if (String(e.message).startsWith(CS_BLOCKED)) throw e; failed++; }
    }
    return { status: 'ok', postings: list, details, note: `${site.platform}/${site.board}${site.only ? ` (${site.only} only)` : ''}: ${list.length} listed, ${details} job pages read${failed ? `, ${failed} could not be read` : ''}` };
  } catch (e) {
    const m = String(e.message || e), blocked = m.startsWith(CS_BLOCKED);
    return { status: blocked ? 'blocked' : 'failed', postings: [], note: `${site.platform}/${site.board}: ${m.replace(CS_BLOCKED, '')}` };
  }
};
// a page of the site people can open (the request that stands for the site, and Careers Page on a new row)
const careersHome = site => {
  const b = String(site.board || ''), [h, x] = b.split('|');
  if (site.platform === 'workday') { const [tw, sn] = b.split('/'); return `https://${tw}.myworkdayjobs.com/${sn || ''}`; }
  if (site.platform === 'oracle') return `https://${h}/hcmUI/CandidateExperience/en/sites/${x || ''}/jobs`;
  if (site.platform === 'successfactors' && x) return `https://${h}/career?company=${x}`;
  if (site.platform === 'eightfold') return `https://${h}/careers${x ? '?domain=' + x : ''}`;
  if (site.platform === 'avature') return `https://${b}/SearchJobs`;
  if (site.platform === 'amazon') return 'https://www.amazon.jobs/en/';
  if (site.platform === 'teamtailor') return `https://${b}/jobs`;
  if (site.platform === 'bamboohr') return `https://${b}.bamboohr.com/careers`;
  if (site.platform === 'breezy') return `https://${b}.breezy.hr/`;
  if (site.platform === 'zoho') return `https://${b}/jobs/Careers`;
  if (site.platform === 'personio') return `https://${b}.jobs.personio.de/`;
  if (site.platform === 'jazzhr') return `https://${b}.applytojob.com/apply`;
  if (site.platform === 'jobvite') return `https://jobs.jobvite.com/${b}/jobs`;
  if (site.platform === 'taleo') return `https://${h}/careersection/${x || ''}/jobsearch.ftl?lang=en`;
  if (site.platform === 'talentera') return `https://${b}/en/job-search-results/`;
  if (site.platform === 'browser') return `https://${b}`;
  if (site.platform === 'recruitee') return /\./.test(b) ? `https://${b}` : `https://${b}.recruitee.com`;
  return `https://${h.split('/')[0]}/`;
};
// the site a Target Companies row points to: Careers Platform / Careers Board columns first, else the Careers Page link
const careersSiteOf = (platform, board, page) => {
  platform = lc(clean(platform)).replace(/^sap /, '').replace(/ recruiting cloud$| hcm$/, ''); board = clean(board); page = clean(page);   // "SAP SuccessFactors", "Oracle Recruiting Cloud"
  if (/^google only/.test(platform)) return { platform: 'google only', board: '', page };
  const key = Object.keys(CAREERS_READERS).find(k => lc(k) === platform || lc(platformLabel(k)) === platform);
  const only = (board.match(/^(.+?)\s+for\s+(.+)$/i) || []);   // "mmc.wd1/MMC for Oliver Wyman": a group site, this company's postings only
  if (key && board) return { platform: key, board: only[1] || board, page, ...(only[2] ? { only: clean(only[2]) } : {}) };
  const d = page ? careersPlatform(page, '') : null;
  return d && CAREERS_READERS[d.platform] ? { ...d, page } : null;
};
// ---- end careers readers ----
