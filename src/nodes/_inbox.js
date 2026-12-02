// ---- inbox tracking and Outreach sync (Batch E3, apply-v1): inserted by //@inbox after //@helpers ----
// Mail is read only. Code sorts each email by fixed phrases (rejection, interview invite, assessment, confirmation, offer)
// and a reply from an Outreach contact by its sender; code matches it to one open Pipeline row by company (the sender's
// domain, or the company named by an application system's email) and role, and decides every change. Anything unclear
// changes nothing and is listed as not matched. Status only moves forward; an offer is listed, never set.
const IB = () => CFG.inbox || {};
const STATUS_ORDER = ['Shortlisted', 'Applied', 'Outreach Sent', 'Replied', 'Screening', 'Interview 1', 'Interview 2+', 'Case / Task', 'Offer'];
const statusRank = s => STATUS_ORDER.map(lc).indexOf(lc(clean(s)));
const isClosedStatus = s => (CFG.closed_statuses || []).map(lc).includes(lc(clean(s)));
// a table read through Graph (values with the header first, and the range's address) -> rows with their cell addresses
const ibTable = R => {
  const values = (R && R.values) || [], m = String((R && R.address) || '').match(/^(.*)!\$?([A-Z]+)\$?(\d+)/);
  if (!m || !values.length) return { rows: [], col: () => -1, cell: () => '', sheet: '' };
  const sheet = m[1].replace(/^'(.*)'$/, '$1').replace(/''/g, "'");
  const col0 = m[2].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, row0 = Number(m[3]);
  const letter = i => { let n = col0 + i + 1, s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
  const head = values[0].map(h => lc(clean(h)));
  const col = name => head.indexOf(lc(name));
  const rows = values.slice(1).map((v, i) => ({ v, n: row0 + 1 + i, get: name => { const c = col(name); return c < 0 ? '' : v[c]; } }))
    .filter(r => r.v.some(x => clean(x) !== ''));
  return { rows, col, sheet, cell: (r, name) => { const c = col(name); return c < 0 ? '' : `${letter(c)}${r.n}`; } };
};
const ibHas = (text, list) => (list || []).some(p => lc(text).includes(lc(p)));
const inboxType = text => {
  const R = IB().phrases || {};
  for (const t of ['offer', 'rejection', 'interview', 'assessment', 'confirmation']) {
    if (ibHas(text, R[t])) return t;
    if ((R[t + '_patterns'] || []).some(p => new RegExp(p, 'i').test(String(text || '')))) return t;   // 2 Dec 2026 (F3)
  }
  return '';
};
const mailDomain = a => lc(String(a || '').split('@')[1] || '');
const domainHit = (d, list) => list.some(x => x && (d === x || d.endsWith('.' + x)));
// 2 Dec 2026 (F): an application system's mail domain with "-mail" in it (a recruiter writing from recruitee-mail.com) counts as that system
const atsHit = d => domainHit(d, IB().ats_domains || []) || domainHit(d.replace(/-mail(?=\.)/, ''), IB().ats_domains || []);
// 2 Dec 2026 (F): a company with no Website Domain is known by a sender domain one of whose labels is its whole name
// (no-reply@acme.com, careers.acme.com for a company named Acme), 4+ letters, never the last label
const nameDomainHit = (d, k) => { const n = String(k || '').replace(/ /g, ''); if (n.length < 4) return false; const l = d.split('.'); return l.slice(0, -1).includes(n); };
const companyKeysOf = (d, ctx) => { const keys = [];
  for (const k of ctx.companies.keys()) { const ds = ctx.domains.get(k); if (ds && ds.length ? domainHit(d, ds) : nameDomainHit(d, k)) keys.push(k); }
  return keys; };
const plainMail = html => String(html || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim();
// What the run knows: open Pipeline rows by company, company domains, Outreach contacts' emails
const inboxContext = (pipe, outr, targ) => {
  const domains = new Map();   // normName(company) -> [domains]
  for (const r of targ.rows) { const d = lc(clean(r.get('Website Domain'))).replace(/^www\./, ''); if (d) domains.set(normName(r.get('Company')), [d]); }
  const companies = new Map();   // normName -> { name, rows }
  for (const r of pipe.rows) {
    const k = normName(r.get('Company')); if (!k) continue;
    if (!companies.has(k)) companies.set(k, { name: clean(r.get('Company')), rows: [] });
    companies.get(k).rows.push(r);
  }
  const contacts = new Map();   // email -> outreach rows
  for (const r of outr.rows) { const e = lc(clean(r.get('Email'))); if (e && /@/.test(e)) { if (!contacts.has(e)) contacts.set(e, []); contacts.get(e).push(r); } }
  return { companies, domains, contacts };
};
// Which listed messages are worth reading in full: a tracked company's domain, an application system, or an Outreach contact
// 19 Nov 2026: LinkedIn Easy Apply confirmation -> the company named in its subject, or ''
const easyApplyCompany = msg => {
  const E = IB().easy_apply || {}, addr = lc(((msg.from || {}).emailAddress || {}).address || '');
  if (!(E.senders || []).map(lc).includes(addr)) return '';
  const subj = clean(msg.subject), i = lc(subj).indexOf(lc(E.subject || 'your application was sent to'));
  return i < 0 ? '' : clean(subj.slice(i + String(E.subject || 'your application was sent to').length)).replace(/[.!]+$/, '').trim();
};
// 2 Dec 2026 (F): LinkedIn's application updates, "Your application to <Role> at <Company>" from jobs-noreply@linkedin.com:
// the company (after the last " at ") and the role come from the subject; the body decides the type (a rejection)
const liUpdate = msg => {
  const E = IB().easy_apply || {}, addr = lc(((msg.from || {}).emailAddress || {}).address || '');
  if (!E.update_subject || !(E.senders || []).map(lc).includes(addr)) return {};
  const subj = clean(msg.subject), m = subj.match(new RegExp('^' + String(E.update_subject).replace(/[.*+?^\u0024{}()|[\]\\]/g, c => '\\' + c) + '\\s+(.+)\\s+at\\s+(.+?)[.!]*\u0024', 'i'));
  return m ? { role: clean(m[1]), company: coName(clean(m[2])) } : {};
};
const inboxCandidate = (msg, ctx) => {
  const addr = lc(((msg.from || {}).emailAddress || {}).address || ''), d = mailDomain(addr);
  if (!d) return '';
  if (ctx.contacts.has(addr)) return 'contact';
  if (coName(easyApplyCompany(msg))) return 'easy_apply';
  if (liUpdate(msg).company) return 'li_update';
  if ((IB().skip_senders || []).some(x => addr.includes(lc(x)))) return '';
  if (atsHit(d)) return 'ats';
  if (companyKeysOf(d, ctx).length) return 'company';
  return '';
};
// 20 Nov 2026: a normalised company name without the place words at its end ("northgate ireland" -> "northgate")
const inboxBaseName = k => {
  const words = (CFG.company_place_words || []).map(normName).filter(Boolean);
  let cut = String(k || '').trim();
  for (let i = 0; i < 3; i++) { const w = words.find(x => cut.endsWith(' ' + x)); if (!w) break; cut = cut.slice(0, -w.length - 1).trim(); }
  return cut;
};
// One email -> { type, company, row (Pipeline), out (Outreach rows), why } or { why } when nothing is changed
const inboxMatch = (msg, ctx) => {
  const addr = lc(((msg.from || {}).emailAddress || {}).address || ''), fromName = clean(((msg.from || {}).emailAddress || {}).name || '');
  const subject = clean(msg.subject), body = plainMail(((msg.body || {}).content) || msg.bodyPreview || '');
  const text = `${fromName} ${subject} ${body}`, date = String(msg.receivedDateTime || '').slice(0, 10);
  const base = { id: msg.id, date, from: addr, subject: subject.slice(0, 120) };
  if (ctx.contacts.has(addr)) {
    const out = ctx.contacts.get(addr);
    return { ...base, type: 'reply', company: clean(out[0].get('Company')), out, pid: clean(out[0].get('Linked Pipeline ID')) };
  }
  const ea = coName(easyApplyCompany(msg));   // 21 Nov 2026: "FansPass | <second name>" -> "FansPass"
  const lu = ea ? {} : liUpdate(msg);
  const type = ea ? 'confirmation' : inboxType(`${subject} ${body}`);
  if (!type) return { ...base, why: 'not a status email' };
  const d = mailDomain(addr);
  let keys = [];
  const byName = (nm, label) => {   // the subject's company only, matched by name (aliases too)
    const k = normName(nm), al = normName(aliasOf(nm, [...ctx.companies.values()].map(c => c.name)));
    const ks = [...ctx.companies.keys()].filter(x => x === k || x === al || inboxBaseName(x) === k);
    return ks.length === 1 ? ks : (ks.length ? ks.filter(x => x === k || x === al) : []);
  };
  if (ea || lu.company) {
    keys = byName(ea || lu.company);
    if (keys.length !== 1) return { ...base, type, company: ea || lu.company, why: (ea ? 'LinkedIn Easy Apply' : 'LinkedIn application update') + ': company not in Pipeline' };
  } else keys = companyKeysOf(d, ctx);
  if (!keys.length) {   // an application system: the company it names (whole words), longest name first
    const t = ' ' + normName(text) + ' ';
    // a short name (under 5 letters, like "Per") counts only written exactly as in Pipeline, as a whole word
    const raw = ' ' + String(text).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
    // 20 Nov 2026: a Pipeline name with a place after it ("Northgate Ireland") also matches the name alone ("Northgate"), 5+ letters,
    // so the company the email names counts whatever the application system's sender (a Workday tenant name)
    const names = k => [k, inboxBaseName(k)].filter((x, i, a) => x && a.indexOf(x) === i && (i === 0 || x.length >= 5));
    keys = [...ctx.companies.keys()].filter(k => names(k).some(v => v.length >= 3 && t.includes(' ' + v + ' ')
      && (v.length >= 5 || raw.includes(' ' + ctx.companies.get(k).name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ')))).sort((a, b) => b.length - a.length);
    keys = keys.filter(k => t.includes(' ' + k + ' ') || !keys.includes(inboxBaseName(k)));   // "Northgate" itself in Pipeline wins over "Northgate Ireland" named as "Northgate"
    keys = keys.filter(k => !keys.some(o => o !== k && o.includes(k) && t.includes(' ' + o + ' ')));   // "Acme" inside "Acme Pay": keep the longer
    // 28 Nov 2026: several companies named (Ashby's own board: "Thanks for your interest in Ashby!", Salesforce in the body):
    // the one the subject names wins, then the one the sender's name names; still several = not matched
    if (keys.length > 1) {
      const inS = s => { const x = ' ' + normName(s) + ' '; return keys.filter(k => names(k).some(v => v.length >= 3 && x.includes(' ' + v + ' '))); };
      const bySubj = inS(subject), byFrom = inS(fromName);
      if (bySubj.length === 1) keys = bySubj; else if (byFrom.length === 1) keys = byFrom;
    }
  }
  if (keys.length !== 1) return { ...base, type, why: keys.length ? 'more than one company named: ' + keys.join(', ') : 'company not matched' };
  const co = ctx.companies.get(keys[0]);
  const open = co.rows.filter(r => !isClosedStatus(r.get('Status')));
  if (!open.length) return { ...base, type, company: co.name, why: 'no open Pipeline row' };
  let rows = open;
  if (open.length > 1) {
    const t = ' ' + normName(`${subject} ${body}`) + ' ';
    rows = open.filter(r => { const k = normName(r.get('Role')); return k && t.includes(' ' + k + ' '); });
    if (rows.length !== 1) {
      const words = r => normName(r.get('Role')).split(' ').filter(w => w.length > 2);
      const score = r => { const w = words(r); return w.length ? w.filter(x => t.includes(' ' + x + ' ')).length / w.length : 0; };
      const best = open.map(r => ({ r, s: score(r) })).sort((a, b) => b.s - a.s);
      rows = best[0].s >= 0.6 && (best.length < 2 || best[1].s < best[0].s) ? [best[0].r] : [];
    }
    if (rows.length !== 1) return { ...base, type, company: co.name, why: `${open.length} open roles at ${co.name}, role not named clearly` };
  }
  return { ...base, type, company: co.name, row: rows[0], pid: clean(rows[0].get('ID')) };
};
// Every change, as cell writes { sheet, address, values, what } plus a readable line each. Changes are worked out on
// copies of the cells, so the inbox changes and the Outreach sync of one run add up without writing a cell twice.
const inboxPlan = (matches, pipe, outr, targ, today, opts) => {
  const P = IB(), cells = new Map(), lines = [];
  const curOf = (t, r, name) => { const a = t.cell(r, name); return a && cells.has(t.sheet + '!' + a) ? cells.get(t.sheet + '!' + a).values[0][0] : r.get(name); };
  const set = (t, r, name, value, what) => {
    const a = t.cell(r, name); if (!a) return false;
    if (String(curOf(t, r, name) == null ? '' : curOf(t, r, name)) === String(value)) return false;
    cells.set(t.sheet + '!' + a, { sheet: t.sheet, address: a, values: [[value]], what }); return true;
  };
  const addNote = (t, r, line) => { const old = String(curOf(t, r, 'Notes') == null ? '' : curOf(t, r, 'Notes')); if (old.includes(line)) return; set(t, r, 'Notes', clean(old) ? old + '\n' + line : line, 'note'); };
  const forward = (r, to, why) => {   // Pipeline Status, forward only, never on a closed row
    const cur = clean(curOf(pipe, r, 'Status'));
    if (isClosedStatus(cur) || statusRank(to) <= statusRank(cur)) return false;
    if (set(pipe, r, 'Status', to, 'status')) { lines.push(`Pipeline ${r.get('ID')} ${r.get('Company')} (${r.get('Role')}): Status ${cur || '(empty)'} -> ${to} (${why})`); return true; }
    return false;
  };
  const xl = iso => xlDate(iso);
  const byId = new Map(pipe.rows.map(r => [String(clean(r.get('ID'))), r]));
  const mark = opts && Array.isArray(opts.markSent) ? opts.markSent : null;   // score-v33: the Mark Sent link: [{ pid, name }]
  const only = !!(opts && opts.confirmOnly) || !!mark;   // score-v33: the Refresh Notes link: confirmations and the Applied Date fill only, no sync or unpark
  for (const m of matches.filter(x => !x.why && (!only || x.type === 'confirmation'))) {
    const tag = only ? `Applied: confirmation email ${m.date}` : `Inbox ${m.date}: ${m.type}, set by agent`;
    // 20 Nov 2026: one email, one Notes line. The Refresh Notes link and the morning run write different words for the same
    // confirmation; either one already there means the email was logged, so the other is not added
    const sameEmail = m.type === 'confirmation' ? [`Applied: confirmation email ${m.date}`, `Inbox ${m.date}: confirmation, set by agent`] : [tag];
    if (m.type === 'reply') {
      for (const o of m.out) {
        if (lc(clean(curOf(outr, o, 'Replied?'))) !== 'yes') { set(outr, o, 'Replied?', 'Yes', 'replied'); lines.push(`Outreach ${o.get('Name')} (${o.get('Company')}): Replied? Yes`); }
        if (!clean(curOf(outr, o, 'Reply Date'))) { set(outr, o, 'Reply Date', xl(m.date), 'reply date'); lines.push(`Outreach ${o.get('Name')}: Reply Date ${m.date}`); }
        addNote(outr, o, tag);
      }
      continue;
    }
    const r = m.row;
    if (m.type === 'offer') { lines.push(`Offer email from ${m.company} (${r.get('Role')}), ${m.date}: listed only, nothing set`); continue; }
    if (m.type === 'rejection') {
      const cur = clean(curOf(pipe, r, 'Status'));
      if (isClosedStatus(cur)) continue;
      set(pipe, r, 'Status', 'Rejected', 'status'); lines.push(`Pipeline ${r.get('ID')} ${m.company} (${r.get('Role')}): Status ${cur} -> Rejected`);
      set(pipe, r, 'Next Action', `Rejection email ${m.date}`, 'next action'); addNote(pipe, r, tag);
      const back = new Date(Date.parse(today + 'T00:00:00Z') + Number(P.park_days || 90) * 864e5).toISOString().slice(0, 10);
      const t = targ.rows.find(x => normName(x.get('Company')) === normName(m.company));
      if (t && !['parked'].includes(lc(clean(curOf(targ, t, 'Status'))))) {
        set(targ, t, 'Status', 'Parked', 'park');
        addNote(targ, t, `Parked by agent after rejection (${clean(r.get('Role'))}, ${m.date}); back to To research on ${back}`);
        lines.push(`Target Companies ${m.company}: Status -> Parked until ${back}`);
      }
      continue;
    }
    if (m.type === 'confirmation') {
      if (!clean(curOf(pipe, r, 'Applied Date'))) { set(pipe, r, 'Applied Date', xl(m.date), 'applied date'); lines.push(`Pipeline ${r.get('ID')} ${m.company}: Applied Date ${m.date}`); }
      forward(r, 'Applied', 'confirmation email');
    } else if (m.type === 'interview') forward(r, 'Interview 1', 'interview invite');
    else if (m.type === 'assessment') forward(r, 'Case / Task', 'assessment');
    if (!sameEmail.some(x => String(curOf(pipe, r, 'Notes') == null ? '' : curOf(pipe, r, 'Notes')).includes(x))) addNote(pipe, r, tag);
  }
  // 19 Nov 2026 (Muiz): Applied Date when you set Status by hand. A row at Applied or later (fill_applied_statuses) with no
  // Applied Date gets fillDate (the previous run's date on a morning run, else today) and a Notes line. A date you typed, or one a
  // confirmation email gave above, is never overwritten. score-v33: the Refresh Notes link fills too (today, its own Notes words).
  if (opts && opts.fillDate) for (const r of pipe.rows) {
    const st = clean(curOf(pipe, r, 'Status'));
    if (!(P.fill_applied_statuses || []).map(lc).includes(lc(st)) || clean(curOf(pipe, r, 'Applied Date'))) continue;
    set(pipe, r, 'Applied Date', xl(opts.fillDate), 'applied date');
    addNote(pipe, r, only ? `Applied Date filled by refresh ${today}: check` : `Applied Date filled by agent ${today}: check (Status ${st}, no date)`);
    lines.push(`Pipeline ${r.get('ID')} ${r.get('Company')}: Applied Date ${opts.fillDate} (filled; Status ${st})`);
  }
  // Outreach sync (4c): Date Sent -> Outreach Date and Outreach Sent; Replied? Yes -> Replied; Outcome "Call booked" -> Screening
  // score-v33 (Muiz 19 Nov 19:17): the Mark Sent link. For each Pipeline ID Muiz sent a LinkedIn note for: the Outreach row with that
  // Linked Pipeline ID (the contact named in notes.md first, else the one row with a LinkedIn Note (draft) and no Date Sent) gets
  // Date Sent = the date given, only when empty (a typed date is kept), and a Notes line. Unknown IDs are listed, nothing changed.
  // The Outreach sync below then moves only those Pipeline rows (Applied -> Outreach Sent).
  const marks = [];
  if (mark) for (const { pid, name } of mark) {
    const os = outr.rows.filter(o => String(clean(o.get('Linked Pipeline ID'))) === String(pid));
    if (!os.length) { marks.push({ id: String(pid), result: 'unknown ID: no Outreach row' }); continue; }
    const named = name ? os.filter(o => normName(o.get('Name')) === normName(name)) : [];
    const open = os.filter(o => clean(o.get('LinkedIn Note (draft)')) && !(Number(curOf(outr, o, 'Date Sent')) > 20000));
    const o = named.length === 1 ? named[0] : (open.length === 1 ? open[0] : (os.length === 1 ? os[0] : null));
    if (!o) { marks.push({ id: String(pid), result: `unclear: ${os.length} Outreach rows, none clearly this note; nothing changed` }); continue; }
    const who = clean(o.get('Name')) || '(no name)', had = curOf(outr, o, 'Date Sent');
    if (clean(had)) { marks.push({ id: String(pid), name: who, result: `already sent ${Number(had) > 20000 ? xlToIso(Number(had)) : clean(had)}; kept` }); continue; }
    set(outr, o, 'Date Sent', xl(opts.sentDate || today), 'date sent');
    addNote(outr, o, `Sent ${opts.sentDate || today} (marked by the Mark Sent link)`);
    lines.push(`Outreach ${who} (${o.get('Company')}): Date Sent ${opts.sentDate || today}`);
    marks.push({ id: String(pid), name: who, result: `Date Sent ${opts.sentDate || today}` });
  }
  const markIds = mark ? new Set(mark.map(m => String(m.pid))) : null;
  if ((!only || mark) && (CFG.outreach_sync || {}).enabled !== false) {
    const byPid = new Map();
    for (const o of outr.rows) { const pid = clean(o.get('Linked Pipeline ID')); if (pid) { if (!byPid.has(pid)) byPid.set(pid, []); byPid.get(pid).push(o); } }
    for (const [pid, os] of byPid) {
      if (markIds && !markIds.has(String(pid))) continue;
      const r = byId.get(pid); if (!r) continue;
      const sent = os.map(o => Number(curOf(outr, o, 'Date Sent'))).filter(n => n > 20000).sort((a, b) => a - b);
      const st = clean(curOf(pipe, r, 'Status'));
      if (isClosedStatus(st)) {   // 18 Nov pm: a closed row keeps its Status; Outreach Date is still filled, Outreach rows get a note
        if (sent.length && !clean(curOf(pipe, r, 'Outreach Date'))) { set(pipe, r, 'Outreach Date', sent[0], 'outreach date'); lines.push(`Pipeline ${pid} ${r.get('Company')}: Outreach Date ${xlToIso(sent[0])} (from Outreach; row ${st})`); }
        for (const o of os) {
          const notes = String(curOf(outr, o, 'Notes') || '');
          if (!(Number(curOf(outr, o, 'Date Sent')) > 20000)) {
            if (/not sending|don't send/i.test(notes)) continue;
            addNote(outr, o, `Not sending (role ${st} ${today})`); lines.push(`Outreach ${o.get('Name') || '(no name)'} (${o.get('Company')}): Not sending (role ${st})`);
          } else if (!clean(curOf(outr, o, 'Outcome')) && !new RegExp(`^Role ${st} `, 'm').test(notes)) {
            addNote(outr, o, `Role ${st} ${today}`); lines.push(`Outreach ${o.get('Name')} (${o.get('Company')}): note Role ${st}`);
          }
        }
        continue;
      }
      if (sent.length) {
        if (!clean(curOf(pipe, r, 'Outreach Date'))) { set(pipe, r, 'Outreach Date', sent[0], 'outreach date'); lines.push(`Pipeline ${pid} ${r.get('Company')}: Outreach Date ${xlToIso(sent[0])} (from Outreach)`); }
        forward(r, 'Outreach Sent', 'Date Sent in Outreach');
      }
      if (os.some(o => lc(clean(curOf(outr, o, 'Replied?'))) === 'yes')) forward(r, 'Replied', 'Replied? Yes in Outreach');
      for (const o of os) {
        const oc = clean(curOf(outr, o, 'Outcome'));
        if (lc(oc) === 'call booked') forward(r, 'Screening', 'Outcome Call booked');
        if (oc) addNote(pipe, r, `Outreach: ${oc} from ${clean(o.get('Name'))}, set by agent`);
      }
    }
  }
  // Parked by the agent after a rejection: back to To research once the date has passed (unless you changed it)
  if (!only) for (const t of targ.rows) {
    const st = lc(clean(t.get('Status'))), m = String(t.get('Notes') || '').match(/Parked by agent after rejection \([^)]*\); back to To research on (\d{4}-\d{2}-\d{2})/);
    if (st === 'parked' && m && m[1] <= today && !String(t.get('Notes')).includes(`Back to To research ${m[1]}`)) {
      set(targ, t, 'Status', 'To research', 'unpark'); addNote(targ, t, `Back to To research ${m[1]}, set by agent`);
      lines.push(`Target Companies ${t.get('Company')}: Parked -> To research (90 days passed)`);
    }
  }
  return { cells: [...cells.values()], lines, marks };
};
// score-v33 (19 Nov 2026 eve): the "When:" line of a notes.md entry, from its Pipeline row's Status. Closed (Expired, Not accepting
// applications, Withdrawn, Rejected, Ghosted) = SKIP; Applied or later = READY; anything before Applied = WAIT.
const NOTE_SKIP = ['expired', 'not accepting applications', 'withdrawn', 'rejected'];
const noteVerdict = st => {
  const s = clean(st);
  if (NOTE_SKIP.includes(lc(s)) || isClosedStatus(s)) return `SKIP (${s})`;
  return s && statusRank(s) >= statusRank('Applied') ? 'READY (Applied)' : 'WAIT (not applied yet)';
};
// ---- morning summary email (Batch E5): the one place the agent sends anything ----
// The hard check: the message must have exactly one recipient, no Cc, Bcc or Reply-To, and that recipient must equal both
// summary_email.to and the signed-in mailbox's own address. Returns '' when it may be sent, or the reason it may not.
const summaryBlock = (msg, to, me) => {
  const want = lc(clean(to)), mine = [me && me.mail, me && me.userPrincipalName].map(x => lc(clean(x))).filter(Boolean);
  const rec = ((msg || {}).toRecipients || []).map(r => lc(clean(((r || {}).emailAddress || {}).address)));
  if (!(CFG.summary_email || {}).enabled) return 'summary email is off';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(want)) return 'no own address set (summary_email.to)';
  if (rec.length !== 1) return `${rec.length} recipients (exactly 1 allowed)`;
  if (['ccRecipients', 'bccRecipients', 'replyTo'].some(k => ((msg || {})[k] || []).length)) return 'Cc, Bcc or Reply-To set';
  if (rec[0] !== want) return 'recipient is not your own address';
  if (!mine.length) return 'could not read the signed-in mailbox address';
  if (!mine.includes(want)) return 'your own address is not the signed-in mailbox';
  return '';
};
