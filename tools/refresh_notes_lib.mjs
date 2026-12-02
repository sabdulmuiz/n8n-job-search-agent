// notes.md helpers for the "Refresh notes" link (score-v33). Pure functions: tested by test/check_refresh_notes.mjs.
// An entry starts with "## <n>. <Company> - <Role>", names its Pipeline row ("Linked Pipeline ID <n>") and has one "- When:" line.
// Only the When line's text changes; the note and every other line stay exactly as written.

export const parseNotes = md => {
  const lines = String(md).split('\n'), entries = [];
  let cur = null;
  lines.forEach((l, i) => {
    const h = l.match(/^##\s+\d+\.\s+(.*)$/);
    if (h) { cur = { heading: h[1].trim(), id: '', name: '', when_line: -1, start: i }; entries.push(cur); return; }
    if (/^#{1,2}\s/.test(l)) { cur = null; return; }   // any other heading ("## No contact") ends the entry
    if (!cur) return;
    const id = l.match(/Linked Pipeline ID\s*:?\s*(\d+)/i);
    if (id && !cur.id) cur.id = id[1];
    const who = l.match(/^\s*-\s*Contact:\s*([^,]+)/i);
    if (who && !cur.name) cur.name = who[1].trim();
    if (cur.when_line < 0 && /^\s*-\s*When:/i.test(l)) cur.when_line = i;
  });
  return entries;
};

// verdicts: { "<Pipeline ID>": "READY (Applied)" | "WAIT (not applied yet)" | "SKIP (<status>)" }
export const rewriteWhen = (md, verdicts) => {
  const lines = String(md).split('\n'), changed = [];
  for (const e of parseNotes(md)) {
    const v = verdicts[e.id];
    if (!e.id || !v || e.when_line < 0) continue;
    const old = lines[e.when_line], indent = (old.match(/^(\s*)/) || ['', ''])[1];
    const next = `${indent}- When: ${v}`;
    if (old !== next) { lines[e.when_line] = next; changed.push({ id: e.id, heading: e.heading, from: old.replace(/^\s*-\s*When:\s*/i, ''), to: v }); }
  }
  return { md: lines.join('\n'), changed };
};

export const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && Number.isFinite(Date.parse(d + 'T00:00:00Z'));

// the plain page Claude in Chrome reads: "done", then company -> READY / WAIT / SKIP
export const plainPage = (date, picks, extra = []) =>
  ['done', '', `Notes for ${date}:`, ...picks.map(p => `${p.company || '(not in Pipeline, ID ' + p.id + ')'}${p.role ? ' (' + p.role + ')' : ''} -> ${String(p.when || '').split(' ')[0]}`), ...(extra.length ? ['', ...extra] : [])].join('\n') + '\n';

// the Mark Sent link's page: "done", then one line per Pipeline ID
export const markPage = (date, results, extra = []) =>
  ['done', '', `Marked sent on ${date}:`, ...results.map(r => `${r.id}${r.name ? ' ' + r.name : ''} -> ${r.result}`), ...(extra.length ? ['', ...extra] : [])].join('\n') + '\n';
