# Setup Guide

Setup takes about an hour the first time. Steps 1 to 11 are a walkthrough; each ends with a check. The reference sections after them cover the workbook columns, settings, the daily review and troubleshooting.

| Step | What you do | Time |
| --- | --- | --- |
| 1 | Get the files ready | 2 min |
| 2 | Prepare your workbook | 5 min |
| 3 | Start n8n | 5 min |
| 4 | Put both workbooks on OneDrive | 5 min |
| 5 | Register n8n with Microsoft | 20 min |
| 6 | Import the workflow and edit Config | 10 min |
| 7 | Get your API keys | 10 min |
| 8 | Create the credentials in n8n | 10 min |
| 9 | Check Target Companies | 5 min |
| 10 | Do a dry run | 5 min |
| 11 | Go live | 2 min |

---

## Step 1: Get the files ready

| File | What it is |
| --- | --- |
| `workflow/job_search_agent.json` | The workflow |
| Your job-search tracker (`.xlsx`) | Your workbook with Pipeline, Outreach and Target Companies tabs. No tracker yet? Use `sample-data/job_search_tracker_template.xlsx` and delete its example rows |
| `sample-data/job_search_tracker_template.xlsx` | A second copy, used only by dry runs |
| Your profile and templates | The facts and message templates the drafts may use (keep them out of the repository) |

## Step 2: Prepare your workbook

The agent writes into Excel tables, so your tracker needs a one-time upgrade. Use the latest copy of your workbook: download it from OneDrive if that is where you edit it.

```
pip install openpyxl
python3 tools/upgrade_tracker.py Job_Search_Tracker.xlsx Job_Search_Tracker_agent.xlsx
```

The script keeps your rows, colours, drop-down lists and formulas. It turns Pipeline, Outreach and Target Companies into tables (`PipelineTbl`, `OutreachTbl`, `TargetsTbl`), fixes the Pipeline IDs as numbers, adds the agent's columns with grey headers to the right of `Notes`, points the Dashboard and Weekly KPIs formulas at the tables, and adds the Holds, Runs and Suppression tabs. Your original file is not changed.

**Check:** open the new file in Excel. Pipeline shows filter buttons on every header, the Dashboard shows the same counts as before, and there are three new tabs at the end.

## Step 3: Start n8n

1. Open Terminal and run `node -v`. Current n8n needs **v24 or higher**. If yours is lower, install the current LTS from nodejs.org and reopen Terminal.
2. Run:

   ```
   npx n8n@latest
   ```

3. Leave that Terminal window open and go to http://localhost:5678. Sign in, or create the owner account.

**Check:** the n8n dashboard loads.

## Step 4: Put both workbooks on OneDrive

1. Go to onedrive.live.com and upload `Job_Search_Tracker_agent.xlsx`. From now on, this is the copy you edit.
2. Open it in Excel for the web. In the address bar, find `resid=` and copy what follows up to the next `&`. It looks like `8F2A1B3C4D5E6F70!123`; if it shows `%21`, write `!` instead. This is your **workbook ID**.
3. Upload the template as well (rename it, for example, `Job_Search_Tracker_TEST.xlsx`) and copy its ID the same way. This is the **test workbook ID**.

**Check:** you have two IDs. Tab names, table names and header rows must stay as they are: the agent finds each table by name and writes each value under the header with the same name. You can keep the workbook open in Excel for the web while the agent runs.

## Step 5: Register n8n with Microsoft

This one-time step lets n8n read and write the workbook.

1. Go to **entra.microsoft.com** and sign in with the account that owns the OneDrive.
   - If it says you have no directory or cannot register apps, sign up at **azure.microsoft.com/free** with the same account, then come back. Microsoft normally asks for a phone number and a card to verify you; the free tier is not charged.
2. Open **App registrations → New registration** and fill in:
   - Name: `n8n`
   - Supported account types: **Accounts in any organizational directory and personal Microsoft accounts**
   - Redirect URI: platform **Web**, address `http://localhost:5678/rest/oauth2-credential/callback`
3. Click **Register**. On the overview page, copy the **Application (client) ID**.
4. Open **Certificates & secrets → New client secret → Add**. Copy the **Value** straight away; it is shown once.

**Check:** you have saved a client ID and a secret value.

## Step 6: Import the workflow and edit Config

1. In n8n, click **Create workflow**, then **⋯ → Import from File**, and choose `job_search_agent.json`. Save.
2. Open the **Config** node and set:
   - `excel_workbook_id: '8F2A1B3C4D5E6F70!123'` (your workbook, Step 4)
   - `test_workbook_id: '...'` (the test copy, Step 4)
   - `profile: [...]` and `sender_first_name`: your own profile text. Write money in US dollars; drafts convert it to AED, SAR or QAR for roles in those markets (`currency`)
   - `outreach_templates`: your hiring-manager and recruiter templates, ending in `[Ask]`
   - `ab_test.asks`: the two asks per template (A = your usual ask, B = the one you want to test)
3. Save the workflow.

Everything else in Config (caps, markets, keywords, discovery searches) can stay as it is for the first run.

## Step 7: Get your API keys

| Service | Where | Free tier |
| --- | --- | --- |
| Groq | console.groq.com → API Keys → Create | about 1,000 requests and 200,000 tokens a day for `openai/gpt-oss-120b` (see the console's Limits page) |
| Gemini | aistudio.google.com → Get API key | per-model limits shown in AI Studio; free-tier prompts may be used by Google to improve its products |
| Serper | serper.dev → dashboard | 2,500 searches in total (one-time) |
| Hunter | hunter.io → API | 50 credits a month (1 per email found) |
| Companies House (optional) | developer.company-information.service.gov.uk → Create an account → Your applications → Create an application (Live) → Create new key (REST) | free; 600 requests every 5 minutes |

Keep keys in n8n credentials only, never in the workbook, a workflow file or the repository.

## Step 8: Create the credentials in n8n

Go to **Credentials → Add credential** and create these five:

| Credential name | Type | Fields | Select it in |
| --- | --- | --- | --- |
| `Groq` | Header Auth | Name `Authorization`, Value `Bearer <Groq key>` | **LLM: Discover / Score / Draft via Groq** |
| `Gemini` | Header Auth | Name `Authorization`, Value `Bearer <Gemini key>` | **LLM: Discover / Score / Draft via Gemini** |
| `Serper` | Header Auth | Name `X-API-KEY`, Value `<Serper key>` | **Serper Discovery, Serper Job Search, Serper Hiring Search, Serper People Search 1** and **2**, **Serper Verify People** |
| `Hunter` | Header Auth | Name `X-API-KEY`, Value `<Hunter key>` | **Hunter Account, Find Email (Hunter), Enrich Person (Hunter), Hunter Email Count, Hunter Domain Search** |
| `Microsoft Excel` | Microsoft Excel OAuth2 API | Client ID and Secret from Step 5, then **Connect my account** and accept | The six **Read** nodes (Read Runs included), the **Add to** nodes, **Add Paused Run**, **Update Target Companies**, and the HTTP nodes **Read Control** and **Write Control** (Authentication: Predefined credential type, Microsoft Excel OAuth2 API) |

Optional, for the job sources (score-v21): `Apify` (Header Auth, Name `Authorization`, Value `Bearer <Apify token>`) in **Apify Usage, Apify Run List, Run Apify** and **Apify Details**; `JSearch` (Header Auth, Name `X-RapidAPI-Key`, Value `<RapidAPI key>`) in **JSearch**; and `Outlook Mail (agent)` (OAuth2 API on Microsoft, with the Mail.Read permission; Mail.Send is not needed) in **Read Alert Mail**. Put `sources.alerts.folder_id` in Config if your alerts go to their own folder. Each source can be turned off in Config (`sources.<name>.enabled`).

Optional, for the UK sponsor check: a `Companies House` credential, type **Basic Auth**, with your Companies House key as the User and the Password left empty. Select it in **CH Search** and **CH Profile**, and set `sponsor_check.companies_house.enabled` to `true`. Without it, a licensed company not on your shortlist stays Check.

Open each node, pick its credential from the drop-down, and save the workflow.

**Check:** the Microsoft credential shows "Account connected", and no node shows a red warning triangle.

## Step 9: Check Target Companies

The agent works from your Target Companies tab. For the first run, keep **3 to 5 rows** at `To research` and set the rest to `Parked` (change them back afterwards).

- **Used by the agent:** `Company`, `Market`, `Track Fit` (BA, GTM, STRAT, SALES, PRODUCT or Multiple; a GTM company is also checked for SALES roles; PRODUCT only with PRODUCT or Multiple), `Sector` (a favoured sector puts the company's roles first), `Status`, `Careers Page` (ideally the Greenhouse, Lever, Ashby, Workable, SmartRecruiters or Pinpoint link; Workday, SuccessFactors, Oracle, iCIMS and the other careers systems work too)
- **Agent columns you can fill:** `Website Domain` (for example `company.com`, needed for email lookups), `Job Link` (a specific posting, LinkedIn included), `Contact's LinkedIn`, `Startup` = Y, `Company LinkedIn Name`

The full column list is under **Reference: the workbook** below.

## Step 10: Do a dry run

1. Click **Execute workflow**. A manual run is a dry run: it reads your workbook, does not call Hunter, and writes only to the test copy. It takes a few minutes.
2. In the test workbook, look at:
   - **Runs**: one row of counts for the run (`discovery_searches` above 0 means discovery ran)
   - **Pipeline**: the roles that passed, as Shortlisted, best first
   - **Outreach**: the draft notes for Tier A contacts
   - **Holds**: every company or role that was skipped, with the reason
3. If a node turns red, click it to read the error and look it up under **Reference: Troubleshooting**.

**Check:** the test copy has new rows, the IDs continue from your own Pipeline, and the drafts read sensibly. Your own workbook is unchanged.

## Step 11: Go live

1. Turn the workflow **Active**. It runs every day at 07:43, Karachi time (change it in **Daily Schedule** or the workflow settings).
2. Keep n8n running: leave the Terminal window open (or run n8n as a LaunchAgent), and make sure the Mac is awake at that time (see **Reference: Run, Pause, catch-up and waking the Mac**).
3. Each morning, review Pipeline and Outreach (see **Reference: Daily review**, and [USER_GUIDE.md](USER_GUIDE.md) for using the agent from Excel).

---

## Reference: Run, Pause, catch-up and waking the Mac

These are optional and macOS-specific. Every live run first passes the **run guard**. It reads the control box on the Dashboard (`ControlTbl`), then checks that no other run of the workflow is going; the daily schedule and the catch-up run at most once a day.

**The control box.** `ControlTbl` sits on the Dashboard at G2:J3 (label in G1): `Agent` (On or Paused), `Paused Until`, `Changed`, `Changed By`. While Agent is Paused, the daily run and the catch-up do not run, and the Runs tab gets one row a day with mode `paused`. On the Paused Until date the agent switches itself back On (`Changed By` = auto-resume) and runs that morning. With no date it stays paused until you press Run. You can also change the Agent cell by hand, from Excel on any device. A pause never stops a run that has already started. Dry runs ignore the box. If the box cannot be read, the run goes ahead as On and a Holds row says so. `tools/upgrade_tracker.py` adds the box to a tracker that lacks it.

**n8n API key (for the run guard).** In n8n, open **Settings → n8n API → Create an API key** (scope: executions, read). Then create a credential of type **Header Auth** named `n8n API key`, with Name `X-N8N-API-KEY` and the key as Value, and select it in the node **n8n API: Running Runs**. Without it the daily schedule still runs, but Run, Pause and the catch-up are refused. The nodes **Read Control** and **Write Control** use your Microsoft Excel credential.

**Token and catch-up run.** `bash tools/catchup/install_catchup.sh` makes a private token in `~/.job-search-agent/token` (readable only by you), copies `catchup.sh` and `agent_control.sh` there, and installs a LaunchAgent that runs at 07:50 every day, when the Mac wakes if it was asleep then, and at login. The catch-up asks the workflow for a run (`kind=catchup`). Put the token's SHA-256 in Config `run_link.token_sha256` (`shasum -a 256 ~/.job-search-agent/token` without the trailing newline, or let your own configure script do it). The token travels in the `X-Agent-Token` header, never in a web address. `install_catchup.sh --new-token` replaces it (then update the hash and re-import). Log: `~/Library/Logs/job-search-agent-catchup.log`. Remove with `--remove`.

**Run and Pause shortcuts.** `python3 tools/catchup/make_shortcuts.py <folder>` writes two signed Shortcuts; double-click each to add it.
- **Run Job Agent** starts a live run now, and switches the agent On if it was paused. A notification says "Started", "Already running" or "n8n not reachable". Runs started this way have a Run ID ending in `-link` and do not count as the daily run.
- **Pause Job Agent** asks "Pause until?": pick a date, or pause until you press Run. A notification confirms it.
Both call `~/.job-search-agent/agent_control.sh`, which reads the token from the file, so the shortcuts themselves hold no secret. In the Shortcuts app, open **Settings → Advanced** and turn on **Allow Running Scripts**. To add a button in Excel, link a shape or cell to `shortcuts://run-shortcut?name=Run%20Job%20Agent` or `shortcuts://run-shortcut?name=Pause%20Job%20Agent`. These work on the Mac that runs n8n, while the workflow is published.

**Market focus and daily target (2 Dec 2026).** The Dashboard's control box has two more cells: Market Focus (K3; All markets, or one market for runs that work on that market only) and Daily Applications Target (L3; 1 to 30, default 15). Set the drop-downs once with the Claude in Excel prompt in `private/reports/claude_in_excel_market_focus.md`; without them a blank or unknown value counts as All markets and 15.

**Evening backlog run (temporary).** `bash tools/catchup/install_backlog_run.sh` adds a 20:13 research-only run that clears the Target Companies backlog; it removes itself after 7 days or once the backlog is cleared (log in ~/Library/Logs/job-search-agent-backlog.log).

**Waking the Mac.** `sudo pmset repeat wakeorpoweron MTWRFSU 07:30:00` (Terminal; it asks for your password) wakes the Mac at 07:30. `bash tools/catchup/install_keepawake.sh` keeps it awake until 14:00, so the 07:43 run, the 07:50 catch-up and the morning Claude Code tasks (09:00 review, 10:11 planner review and fixes, 11:15 packs) can finish; after that the Mac sleeps as usual. Scheduled Claude Code tasks run only while the Claude desktop app is open. A MacBook must have its lid open (and is best plugged in). To undo the wake: `sudo pmset repeat cancel`. A run can take longer than that hour, so also run `bash tools/catchup/install_run_awake.sh <workflow id>` once: it checks every minute whether a run is in progress and keeps the Mac awake until it ends (remove it with `--remove`). For careers sites that build their job list in the browser (Careers Platform "Browser"), run `npm install` and `npx playwright install chromium` once, then `bash tools/catchup/install_browser_reader.sh <files folder>` (the folder in Config `sponsor_check.files_dir`): it reads those sites at 07:31, before the run, in about 1-5 minutes (log in ~/Library/Logs/job-agent-browser-reader.log).

**Finding a contact yourself.** The LinkedIn Queue sheet has a "Find contact" list (columns AM to AQ): open Tier A roles the agent found no contact for. Its link opens a LinkedIn people search for the company and the role's team in your own browser; add the person you choose to Outreach.

**Checking a workbook.** `node tools/check_workbook.mjs` reads your workbook and the test copy (read-only, through Graph with your Microsoft Excel credential) and prints PASS or FAIL for the tables, headers, drop-down lists and the Target Companies rules. Run it after you change the workbook's layout.

---

## Reference: the workbook

**Target Companies.** Your columns: `Company`, `Market`, `Sector`, `Track Fit`, `Careers Page`, `Hires Expats / Sponsors?`, `Contact Found?`, `Status`, `Notes`. Agent columns:

| Column | Meaning |
| --- | --- |
| `Website Domain` | Email domain, e.g. `acme.com`. Taken from the careers page or Job Link when that is the company's own site. Without it, Hunter is asked by LinkedIn profile and the email is marked unconfirmed. |
| `Job Link` | A posting you want scored: Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Pinpoint, LinkedIn (`linkedin.com/jobs/view/…`), Bayt, GulfTalent, Naukrigulf, Indeed, Welcome to the Jungle, or the company's own careers page. Several links can go in one cell, separated by spaces. |
| `Contact's LinkedIn` | A LinkedIn profile URL you want contacted for this company. For a LinkedIn Job Link you usually do not need it: the agent reads the job poster from the page itself. |
| `Startup` | `Y` lets the persona ladder include founders |
| `Company LinkedIn Name` | The company name as LinkedIn shows it, if it differs. The agent fills an empty one from a LinkedIn job page it read for the company |
| `Last Researched` | Filled by the agent after each full research |
| `Careers Platform` | The system behind the careers site: Greenhouse, Ashby, Lever, Workable, SmartRecruiters, Pinpoint, Workday, SuccessFactors (SAP), Oracle (Oracle Recruiting Cloud), Phenom, Eightfold, iCIMS, Teamtailor, Recruitee, Avature, Amazon, Radancy, BambooHR, Breezy, Zoho Recruit, Personio, JazzHR, Jobvite, Taleo, Talentera, Own site (JobPosting), Browser (a site that builds its job list in the browser: Careers Board is the job list's address without https://, read each morning by tools/browser_reader.mjs), or Google only. Filled by the agent; you can type one |
| `Careers Board` | The site the agent reads for that platform, for example `acme.wd3/External` for Workday. A blocked site shows `blocked <date>: ...` here |

How `Status` steers the agent:

| Status | When the agent researches it | Afterwards |
| --- | --- | --- |
| `To research` (or blank) | Every run, first | Set to `Researched` |
| `Researched`, `Contacted`, `Applied` | When `Last Researched` is older than 14 days (7 for a Google only target whose site blocks the agent) | Unchanged; `Last Researched` updated |
| `Parked` | Never | Unchanged |

A new `Job Link` is always processed, whatever the date (only that link, if the company was researched recently). Companies that discovery finds are added at the bottom: `Researched` when they were researched in the same run, `To research` (with their link) when the run had no room. A company with a `Rejected` or `Withdrawn` Pipeline row in the last 90 days is skipped.

**Pipeline and Outreach.** The agent adds rows and never edits them afterwards. It leaves your action columns empty: Applied Date, Outreach Date and Interview Date in Pipeline; Date Sent, Replied?, Reply Date and Outcome in Outreach. Follow-up Due and Days Since Applied are table formulas, so they work for agent rows too. Outreach Follow-up Due is Date Sent + 7, left empty for a finished row: Replied? = Yes, any Outcome, "Not sending" in Notes, or a closed Pipeline row. Each Outreach row's `Linked Pipeline ID` is the ID of its role. For a row you add by hand, type the next ID.

**Suppression** rows have a `Type` (`company`, `domain`, `person` for a LinkedIn URL, or `email`), a `Value`, a `Reason` and the date `Added`. Suppressed companies are skipped before any API call; suppressed people and emails are not drafted. Anyone already in your Outreach tab is never drafted again either.

## Reference: Settings worth knowing

- `profile` and `sender_first_name`: scoring and drafts use only this text, and a draft with a number not found in your profile, your template or the posting is held. A sentence stating a goal you did not give, or work your profile does not describe, is removed and quoted in Notes. Every draft ends with `sender_first_name` on its own line.
- `outreach_templates`, `ab_test.asks`: one template per contact type (hiring manager, recruiter) and two asks each (1 and 2, written to Outreach as `Ask Variant`). A recruiter, talent or HR contact gets the recruiter template; everyone else gets the hiring-manager one.
- `limits`: the model is asked for a note of at most `linkedin_note_target_chars` (270), so it lands under `linkedin_note_max_chars` (300). A note still over 300 is sent back to the same model up to `shorten_requests` (2) times, to shorten the proof point and keep the ask word for word. If it is still too long, code builds it from the template: "Hi [Name], I applied for the [Role] role." + the model's personal line if it fits + the proof point for the role's track (`fallback_proof`) + the ask. Notes then say "draft built from template". An InMail follows the same steps with its own limits (`inmail`).
- `fallback_proof`: one proof point per track, in your profile's words with its numbers exactly as in the profile. Numbers written as words count too ("three" is 3); if a proof point has a number that is not in your profile, the configure step stops and names it.
- `draft_tiers`: `['A']` drafts outreach for Tier A roles only (Tier B roles are listed in Pipeline with their contact, if one was found). Use `['A', 'B']` to draft for both.
- `pipeline_values`: the Status for new rows, CV Version per tier, the market list, which job boards count as which Source, and the Next Action text.
- `targets`, `recheck_after_days`, `skip_company_statuses`, `skip_company_days`: the Target Companies cadence above.
- `currency`, `pkr_per_usd`: rates for converting the US-dollar figures in your profile (AED, SAR, QAR pegged; PKR from `pkr_per_usd` with its `rate_date`; drafts use it, `/tailor-cv` does not convert money). Update the PKR rate now and then. Other markets keep US dollars.
- `market_priority`: UAE, Saudi Arabia, UK, Ireland, Qatar, Netherlands, Pakistan, Remote, Other. Pakistan (Karachi, Lahore, Islamabad) needs no sponsorship.
- `home_country`, `remote_ok_words`, `remote_limited`: Remote means a role you can do from your home country (anywhere, EMEA, your region). A remote role limited to a country outside your markets ("Remote - US") gets Market Other with a Notes line, and gets a Hunter lookup or draft only when credits are left after your markets' roles.
- `caps`, `markets`, `tracks`, `rubric`, `persona_ladder`, `eligibility_rules`, `max_years_required` (3): edit as needed. The `tracks` keywords decide the track points: a role whose title holds one gets the full 30. `exclude_title_keywords` (intern, trainee, graduate programme and similar) are never added to any track. Seniority: years asked within `max_years_required` get the full 25; with no years stated, an analyst, associate, executive, specialist, representative or sales title gets 25 and a senior title (or a manager outside sales) gets `senior_no_years_points` (10); a senior, lead or principal title with no years stated reaches Tier B at most. A plain product manager title with no years stated gets `product_no_years_points` (10). `exclude_title_exceptions` keeps APM programmes. `track_scoring` tells the model which kinds of profile experience count as skills and domain for each track. `favoured_sectors` lists the Sector words that put a company's roles first in priority order, contact drafts and Hunter credits.
- `autofill` (on, 5 a run): one Google search per company with an empty Website Domain or Careers Page, once per company. Check values marked "filled by agent: check" in Notes.
- `contact_teams`, `contact_team_ok`, `contact_team_by_track`, `contact_regions`: a contact must work in the role's own team (or one listed as fine for it) and cover the role's region. Someone from another team or region is not chosen; the contact is left empty instead, with the reason in Notes.
- `contact_functions`: headline words that put a contact in the role's own function, per track. Someone in that function and in the role's market is chosen over a more senior person in a neighbouring team or another country.
- `languages_spoken` (English, Urdu): list every language you speak. A posting that requires a language not on this list is held, and the Holds reason names the language. A language that is only preferred or a plus keeps the role, with a Note.
- `sponsor_check`: the UK sponsor check. `files_dir` is a folder under `~/.n8n-files` (n8n may only read and write there) that holds the register copy, `sponsor_shortlist.json` and the Companies House cache. `confirmed` saves a name you have checked: brand -> register name, or `''` for not a sponsor. A role at a Check company is held as "UK: sponsor unclear, confirm" until you confirm it. A posting that says it cannot sponsor is held; one that asks for the right to work in the UK is kept, with a note. Drafts never mention visas or sponsorship.
- `discovery.searches`: keywords, locations and job boards per market. `'ATS'` in `boards` means `discovery.ats_sites`, the public boards the agent reads (Greenhouse, Ashby, Lever, Workable); roles found there are read from the board, and its date decides freshness. `discovery.tech_tilt_words` are added to each search as one OR group, as many as fit in Google's 32-word limit (`[]` turns this off). `discovery.enabled: false` turns discovery off.
- `listing_page_patterns`, `listing_link_patterns`: Google results that are a search or listing page ("Jobs at ...", "6 vacancies", "Careers") are ignored instead of held.
- `hunter_domain_search`: the fallback for Tier A roles with no contact. `enabled: false` keeps every Hunter credit for email lookups.
- `read_linkedin_pages`: reads LinkedIn job pages logged out. `false` uses Google's copy only.
- `manual_runs_live: true` makes **Execute workflow** a live run.
- When you edit a prompt in **Build Scoring Prompt** or **Build Draft Prompt**, bump `prompt_versions` so results stay comparable.

**Choosing models.** Config has two slots, `gemini` and `groq`, and one order per step. By default scoring tries Groq first and Gemini second, and drafting does the reverse. The second model is used only when the first errors (for example a daily limit) or returns invalid JSON, and the `Agent Version` column records which one produced each row. To use one provider only, set `score: ['gemini']` and `draft: ['gemini']`. To put another provider in a slot (Claude, OpenAI), change that slot's `base_url` and `model` and the key in its credential. If a provider rejects `response_format`, set the slot's `json_mode` to `false`.

## Reference: Daily review

1. In **Pipeline**, filter `Status` = Shortlisted and `Run ID` = today's run. Open each job link. Read `Fit Reason`, `Missing Info` and `Notes`.
2. Apply. Tier A: tailor your CV first; Tier B: the master CV shown in `CV Version`. Then set `Status` to Applied and fill `Applied Date`.
3. In **Outreach**, find the row with that `Linked Pipeline ID`. Open the contact's LinkedIn, check `Contact Check`, edit the draft, send it by hand, and fill `Date Sent` (and `Outreach Date` in Pipeline). A row that says the note "reads almost the same" as an earlier one needs a line about this person first.
4. Skim **Holds**. A role you would still like can be pasted into the company's `Job Link`; it is processed on the next run.
5. `Phone` shows a number only when Hunter has one. A source marked `unconfirmed` came with an email that failed `contact_check`, so check it before calling.

| `Contact Check` | Meaning |
| --- | --- |
| Verified: LinkedIn (+ location) match | Hunter links the email to the same profile |
| Likely: location / title matches | Other details agree |
| Check: … | The email may belong to someone else; the row is set to LinkedIn |
| Unverified / No email found | Nothing to compare; LinkedIn |

Your Dashboard and Weekly KPIs keep working as before: they count your Applied Dates, Date Sent and replies, which the agent never fills.

## Reference: Model comparison

To compare models, label your own calibration set (format in `calibration/README.md`) and run:

```
export GEMINI_API_KEY=...   GROQ_API_KEY=...
node eval/compare_models.mjs --inputs my_inputs.json --expected my_expected.json --profile my_profile.txt
```

Paid models (Claude, OpenAI) are skipped unless you add `--allow-paid`. Fill `eval/out/drafts_to_rate.csv`, save it as `eval/out/ratings.csv` and run the script again to include the draft ratings in `eval/out/report.md`.

## Reference: Troubleshooting

| What you see | Fix |
| --- | --- |
| Excel node: "ItemNotFound" or 404 | The workbook ID is wrong, or a tab or table was renamed. Check `excel_workbook_id`, `test_workbook_id` and the names under `workbook` in Config |
| Excel node: "The requested resource doesn't exist" on a table | The workbook was not upgraded (Step 2), or the table was converted back to a range |
| Update Target Companies: "No data found in the specified range" | The Target Companies tab has no rows, or something sits above its header row. The run carries on; the update is skipped |
| Excel node: 401 or "AADSTS" error | Reconnect the Microsoft credential; check the redirect URI and that the app allows personal Microsoft accounts |
| A column stays empty in Excel | Its header was renamed. Headers must match `sample-data/workbook_schema.json` |
| Dates show as numbers (46331) | The column lost its date format. Select the column and choose a date format |
| A Target Companies row was not updated | Two rows share the same `Company`; only the first is updated. Keep company names unique |
| Dry run writes nothing | `test_workbook_id` is empty. The rows are still visible in the **Build Run Output** node |
| Every company held as "No open roles found" | Put the job-board URL in `Careers Page`; guessed slugs only work when they match the company's board name |
| Many "Date unknown" holds | The board only gives an updated date. Set `trust_updated_dates: true` if you accept that risk |
| LLM 401 | The `Groq` or `Gemini` credential needs `Bearer ` before the key |
| LLM 404 model not found | Change that slot's `model` in Config (`llm.providers`) to a model listed for your key |
| LLM 429 | The model is at its limit. The agent waits and retries the same model up to three times (`llm.retry_waits`), then the other slot takes over. Roles that still fail are held and retried the next run. If it happens every day, lower `daily_company_cap` or Groq's `pace` |
| Holds with "parse failed" | Both models returned invalid JSON; the reason lists each attempt. Run again, or raise `max_tokens_score` |
| "LinkedIn Job Link not found through Google" | New postings take a day or two to be indexed. Paste the company's own job link, or wait for the next research |
| "Your Job Link page has almost no readable text" | The careers page is built with JavaScript. Paste its Greenhouse, Lever, Ashby or LinkedIn link instead |
| "The person in Contact's LinkedIn … was not found through Google" | Check the profile URL. The persona ladder is used for that run |
| Serper or Hunter 401/403 | Wrong credential on that node; both use header `X-API-KEY` with different keys |
| Hunter errors in Holds | Hunter calls are never retried. Check credits, or set `hunter_daily_cap` lower |
| "Hunter budget reached" in Holds | The credits left, spread over the days until Hunter's reset, allowed fewer lookups than the cap. Those contacts are LinkedIn only. The Runs row shows `hunter_credits_left` |
| "Backup company-wide search skipped" in Holds | Tier A contact lookups used today's Hunter budget first, and fewer than 2 credits were left for the backup search. Find a contact on LinkedIn yourself |
| "control table … could not be read" in Holds | The run went ahead as if the agent were On. Check that the Dashboard still has `ControlTbl` (run `node tools/check_workbook.mjs`) |
| Run stops after one company | **Pause (companies)** must connect back into **Loop Companies** |
| Holds with stage "check yourself" | The job page showed a bot check (Bayt and GulfTalent often do), or the agent found the role through Google and could not read its full description. Only Google's snippet was known, so the role is not scored and its company is not added. Open the link in your browser; if you want it, apply directly or paste the company's own job link into `Job Link` |
| Your LinkedIn Job Link shows "Google snippet only" | LinkedIn showed a sign-in wall to the agent, so the role was scored from Google's snippet and Notes say so. If it scores under 60 it is held as "check yourself" with the link instead of a Skip. Paste the company's own job link for a full description |
| Discovery finds nothing | Check the Runs tab: `discovery_searches` above 0 means the searches ran. Add keywords, or another board to a market's `boards` (`discovery.recency` is already the past month) |
| Too many new companies from discovery | Lower `discovery.max_companies_per_run` or `targets.max_added_per_run`, or set `targets.add_discovered: false` |
