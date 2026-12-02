// Started through the webhook: the Run Job Agent shortcut (kind=button), the Pause Job Agent shortcut
// (kind=pause, until=YYYY-MM-DD or empty) or the catch-up job (kind=catchup). The private token comes in the
// X-Agent-Token header (never in the address). The run guard decides what happens.
const j = $input.first().json || {};
const q = j.query || {};
const h = Object.fromEntries(Object.entries(j.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
const kind = ['catchup', 'pause', 'backlog'].includes(q.kind) ? q.kind : 'button';   // 2 Dec 2026: backlog = the evening backlog run (Part G)
return [{ json: { mode: 'live', trigger: kind, link_token: String(h['x-agent-token'] || ''), pause_until: String(q.until || '').trim(),
  power: ['battery', 'mains'].includes(q.power) ? q.power : '', market: String(q.market || '').trim().slice(0, 40) } }];   // 2 Dec 2026 (B4): &market=UK, one run's focus
