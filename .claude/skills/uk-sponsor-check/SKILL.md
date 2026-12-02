---
name: uk-sponsor-check
description: Check whether one company is a licensed UK Skilled Worker sponsor (A-rated) on the GOV.UK register, using the job agent's own matching and confirmed names. Use when asked "is <company> a UK sponsor?", to confirm a "UK sponsor unclear" hold, or before adding a confirmed name.
---

# UK sponsor check

Checks one company name against the latest local copy of the GOV.UK Register of Licensed Sponsors (Workers), with the same matching the agent uses (`sponsorFind` in `src/nodes/_helpers.js`). It reads only local files; nothing is downloaded or sent.

## Run

```bash
node .claude/skills/uk-sponsor-check/sponsor_check.mjs "Company name"
```

Add `--json` for machine-readable output, or `--register <csv>` to use another register copy. By default it reads `~/.n8n-files/job-agent/sponsor_register.csv`, which the agent refreshes on every run.

## What it reports

- Sponsor: Yes (Skilled Worker route, A rating), No (not on the register, B-rated, another route only, or confirmed as not a sponsor) or Check (several possible names).
- Register name, rating, routes and town.
- How it was matched:
  - `confirmed`: from `private/sponsor_confirmed.json`, with the source when one is recorded.
  - `tier A`: your shortlist.
  - `exact`: same name without Ltd, Limited, PLC, LLP, UK, Group, Holdings, International or The. Case, punctuation, accents and "&"/"and" are ignored.
  - `same brand`: the brand plus only company words, such as "Stripe Payments UK Ltd".
  - `loose` / `contains`: possible names to confirm.
  - The brand is also tried without a bracket, ".com", a region at the end ("EMEA", "MENA", "Switzerland") and as the parent in "X by Parent".

## Confirming a name

When the answer is Check, or a brand trades under another legal name, look up the legal name in a free source: the company's website footer or imprint, its terms, or Companies House. Then add it to `private/sponsor_confirmed.json`:

```json
"Brand": { "name": "Exact Register Name Ltd", "source": "where you found it", "kind": "legal name or parent", "date": "YYYY-MM-DD" }
```

An empty `name` means the brand is confirmed as not a sponsor. Run `node private/configure_workflow.mjs` afterwards, so the agent's Config gets the new name, and re-run this check.

The town on the register is only a tiebreak between two names. It is never a reason to say No.
