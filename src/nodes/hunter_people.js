// HUNTER FALLBACK, step 3: the people Domain Search returned (about 1 credit each), one item per person,
// with the Google query that will check them.
//@helpers
const picks = $('Need Domain Search?').all().map(i => i.json);
const out = [];
let returned = 0;
$input.all().forEach((it, i) => {
  const p = picks[i]; if (!p) return;
  const emails = (((it.json || {}).data || {}).emails) || [];
  returned += emails.length;
  for (const e of emails) {
    if (!e.first_name || !e.last_name) continue;
    const handle = e.linkedin ? (handleOf(e.linkedin) || String(e.linkedin).replace(/^.*\//, '')) : '';
    const name = clean(e.first_name + ' ' + e.last_name);
    out.push({ json: { job: p.job, person: { name, first: clean(e.first_name), last: clean(e.last_name), position: clean(e.position), department: e.department || '',
        email: e.value || '', verification: e.verification || {}, phone: e.phone_number || '', handle },
      q: handle ? `site:linkedin.com/in/${handle}` : `site:linkedin.com/in "${name}" "${p.job.linkedin_name || p.job.company}"` } });
  }
});
return out.length ? out.map((o, k) => ({ json: { ...o.json, returned: k === 0 ? returned : 0 } })) : [{ json: { skip: true, returned } }];
