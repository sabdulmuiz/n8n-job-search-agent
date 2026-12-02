# Job Search Agent

**An n8n workflow that researches your target companies every morning, scores how well you fit each fresh role, finds the right person to contact and drafts the outreach for you to review.** Everything lands in your own Excel job-search tracker: roles in Pipeline (Status `Shortlisted`), drafts in Outreach, and research dates in Target Companies. Each day it also searches LinkedIn, Bayt, GulfTalent, Naukrigulf, Indeed and GTM job boards through Google for new roles. It runs on free tiers, and nothing is sent automatically.

![n8n](https://img.shields.io/badge/built%20with-n8n-EA4B71)
![LLM](https://img.shields.io/badge/LLM-Groq%20%2B%20Gemini%20(any%20OpenAI--compatible)-4285F4)
![Cost](https://img.shields.io/badge/cost-100%25%20free%20tiers-2EA44F)
![Storage](https://img.shields.io/badge/tracker-Excel%20on%20OneDrive-217346)
![License](https://img.shields.io/badge/license-MIT-blue)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
  <img alt="Workflow: target companies, find roles, filter, score and contact, email and readiness, drafts, ready to review in Pipeline and Outreach" src="assets/architecture-light.svg">
</picture>

This project started from my [Partner Research & Outreach Agent](https://github.com/sabdulmuiz/n8n-partner-research-agent). It reuses that agent's LinkedIn search, its rule that a contact is kept only if their profile URL really appeared in the search results, and its `contact_check` between Hunter's data and the person's LinkedIn, location and title. The decision logic is adapted from Tim Scheuer's [GTM Architecture Kit](https://github.com/timscheuerai/gtm-architecture-template) (MIT), rebuilt as n8n Code nodes so that it runs without a paid platform.

---

## Design principles

- **The model scores; code decides.** The LLM returns points per rubric criterion, a reason and any eligibility flags. Code nodes sum the points and set the tier, the skip and the send channel. Two criteria are decided in code outright (score-v4, extended in score-v6 and score-v7): track match (a track keyword in the title, or in the description's opening) and seniority. Seniority gets full points when the years asked are within your limit (3), or when no years are stated and the title is analyst, associate, executive, specialist, representative, any sales title, or an associate or junior product title (Notes: "Years not stated"). A senior, lead, head, principal or director title, or a manager outside sales, with no years stated gets 10 points (Notes: "Senior title, years not stated: check the level"); a senior, lead or principal title with no years stated also reaches Tier B at most. A plain product manager title with no years stated gets 10 points (Notes: "Product title, years not stated: check the level"). More than 3 years asked is held. A title with neither a level word nor years gets 0. A role whose title matches none of your tracks reaches Tier B at most. The model's own points (skills + domain, out of 45) must also reach 20 for Tier B and 30 for Tier A (`model_min`, score-v5). The prompt tells the model, per posting, which kinds of profile experience count as matching skills and domain for that posting's track (`track_scoring`, score-v7), and skills count what the duties call for, not only a tools list; below 20 the role is held at the fit gate with "skills/domain too low". Scoring runs at temperature 0 with a fixed seed. Fit Reason ends with what code decided.
- **One active role per company (score-v8).** A company keeps one active Pipeline row (any Status but Rejected, Ghosted, Withdrawn or Expired); a few dream targets, named in a private file, may have two. When several roles pass, the best is kept: the highest fit, then a track with its own master CV. The others go to Holds as "Another role at <company> is active (Pipeline ID x)", with no draft and no Hunter lookup, and come back for scoring once the active row closes. Senior product titles (senior, lead, principal, staff, head of, director, group) and senior or lead account managers are held before scoring; associate, junior, APM and product analyst titles never are. Track keywords ignore brackets and punctuation, so "Risk (Data) Analyst" matches "risk analyst".
- **Separate gates.** Role fit and eligibility decide whether a role enters Pipeline; eligibility is checked first, so a hold names the blocker even when the fit is also low. Contact fit and send readiness decide whether it also gets an outreach draft. A high score never overrides a failed gate.
- **Unknown scores zero.** Missing evidence is listed in `Missing Info`. A posting with an unknown date is treated as not fresh.
- **Fit and priority are different.** Fit is how well you match the role. Priority order is tier, then the newest posting (by day; a posting from the last 24 hours gets "New (24h)" in Notes), then favoured sector (a Target Companies Sector that names SaaS, fintech, payments, AI, data, tech, e-commerce, marketplace, proptech or HR tech: `favoured_sectors`), then English-only roles before roles that prefer another language, then your own job links, then market, then freshness. Contact drafts and the Hunter budget follow the same order. The favoured sector never changes a fit score.
- **Every hold has a reason.** Each skipped company, posting or contact gets a row in the Holds tab.
- **Job descriptions are untrusted data.** Both prompts tell the model to ignore instructions inside postings and search results, and the test set includes one such posting.
- **Bounded batches.** Daily caps on companies, postings per company and Hunter lookups, with the best candidates first.
- **Traceable.** Every Pipeline row records the run, the prompt versions and the models; every Outreach row records the Ask Variant (1 or 2).

## Your workbook

The agent works inside the job-search tracker you already keep (the layout comes from a job-search playbook: Pipeline, Outreach, Target Companies, Weekly KPIs and a Dashboard). `tools/upgrade_tracker.py` makes such a workbook ready once, without changing your rows, colours, drop-down lists or formulas:

- Pipeline, Outreach and Target Companies become Excel tables, so a row the agent adds lands directly under your last row and the formula columns fill themselves.
- The agent's own columns are added to the right of `Notes`, with grey headers.
- Dashboard and Weekly KPIs formulas point at the tables, so they grow with them.
- Holds, Runs and Suppression tabs are added.

`sample-data/job_search_tracker_template.xlsx` is the same layout with fictional rows, for anyone starting from scratch.

| Tab | What the agent does | What stays yours |
| --- | --- | --- |
| **Target Companies** | Reads every row. Researches `To research` rows first, then `Researched`, `Contacted` and `Applied` rows again once `Last Researched` is 14 days old (7 days for a "Google only" target whose own site blocks the agent); `Parked` never. Afterwards it sets `To research` to `Researched`, fills `Last Researched`, `Contact Found?` and an empty `Careers Page`, `Website Domain` or `Company LinkedIn Name`, and adds the companies that discovery found. For an empty `Website Domain` or `Careers Page` it runs one Google search per company (once only, up to 5 a run): a site named after the company gives the Website Domain. `Company LinkedIn Name` is the company name exactly as a LinkedIn job page the agent read shows it (no extra searches; a name you typed is never changed). For the Careers Page, a job board the agent reads (found by the search, or guessed from the name) comes first, and counts only if its postings name the company; the company's own careers page is used when there is no such board. A careers page on the company's own site never stops the agent guessing and reading its job board. Values it fills add "filled by agent: check" to `Notes`; what it cannot confirm stays empty, with the reason in Holds (stage `auto-fill`) | Status changes after you apply or message, Sector, Notes. No formulas on this tab: the agent writes it back as values |
| **Pipeline** | Adds one row per role that passed fit and eligibility: `Status` Shortlisted, Tier, Track, Market, Source, Job Link, Posted Date, Visa Sponsored?, Salary (as listed), CV Version (Tailored for Tier A, the track's master CV for Tier B), the contact, Next Action, and the next free ID. Job Link and Apply Link are plain URLs (a link formula would be copied by Excel into every empty cell of its column). | Applied Date, Status, Outreach Date, Interview Date |
| **Outreach** | Adds one row per drafted contact (Tier A by default), linked to the role's Pipeline ID: Name, Their Role, Type, Channel, LinkedIn Profile (plain URL), LinkedIn Note (draft), Email / InMail (draft), email status, phone, contact check, Ask Variant. With no verified email, a Tier A contact gets a short InMail in Email / InMail (draft) instead, starting with the label "InMail" (subject up to 200 characters, about 120 words, never over 1,900 characters, checked like the note) | Date Sent, Replied?, Reply Date, Outcome |
| **Holds / Runs** | One row per skip with the reason; one row per run with the funnel, the costs and the Hunter credits left | |
| **Dashboard** | Reads and writes only `ControlTbl` (the control box at G2:J3: Agent On or Paused, Paused Until) | Everything else |
| **Suppression** | Read only: companies, domains, people (LinkedIn URL) or emails never to contact | Everything |

The agent never writes Date Sent or any status after `Shortlisted` (except Expired, when a Shortlisted role is gone from its board, its page is gone or says it is filled, or its LinkedIn page says it is no longer accepting applications). Applied Date is written only from a confirmation email (company or LinkedIn Easy Apply) or, when you set a row to Applied and leave the date empty, with a "check" note, so the Dashboard and Weekly KPIs keep counting your own actions. Anyone already in your Outreach tab is not drafted again, and a company with a `Rejected` or `Withdrawn` Pipeline row in the last 90 days is not researched.

## What one run does

A run starts from the daily schedule (07:43), the catch-up job (when the Mac was asleep then), the **Run Job Agent** shortcut (also from a button in your workbook), or the editor (a dry run). A run guard reads the control box on the Dashboard first: while the agent is Paused, the schedule and the catch-up do not run (once Paused Until has come, it switches back On by itself), and Run switches it On. A live run goes ahead only if no other run is going, and the schedule and catch-up run once a day at most (see [docs/USER_GUIDE.md](docs/USER_GUIDE.md) and the setup guide).

| Step | Done by | LLM calls |
| --- | --- | --- |
| 0. Board check: every Greenhouse, Ashby, Lever and Workable board of your companies, read through its free API. A company with a new matching role (within 7 days) is researched in full this run, ahead of the queue; a Shortlisted role its board no longer lists becomes Expired | HTTP + Code | 0 |
| 0. UK sponsor check: the latest GOV.UK Register of Licensed Sponsors (Workers) is downloaded (the last good copy is kept and used if the download fails). Each company is matched to it: Skilled Worker route and A rating (Premium counts) with Companies House active is Yes; not on it, B-rated or in liquidation, administration, a voluntary arrangement or a proposal to strike off is No; several possible names is Check. Target Companies in the UK get Yes, No or Check with the register name in Notes, re-checked daily (a lost licence goes to Holds) | HTTP + Code | 0 |
| 0. Discovery: your alert keywords per market, searched through Google on the job boards the agent reads and the ones you use (see below) | Serper + LLM | 1 a day |
| 1. Intake: Target Companies due by status and date, plus the companies discovery found; normalise to domain, dedupe, skip suppressed ones; new job links and discovered roles first, then `To research`, then market priority; cap the batch | Code | 0 |
| 2. Find roles in public Greenhouse, Lever, Ashby, Workable, SmartRecruiters and Pinpoint job-board JSON, and on the company's own careers site (Workday, SAP SuccessFactors, Oracle Recruiting Cloud, Phenom, Eightfold, iCIMS, Teamtailor, Recruitee, Avature, Amazon, Radancy, BambooHR, Breezy, Zoho Recruit, Personio, JazzHR, Jobvite, Taleo, Talentera, or schema.org JobPosting data on its job pages; sites that build their list in the browser are read each morning by a headless browser before the run); Google (Serper) only when none answers. Your **Job Links** and discovered roles are read too, and roles listed without a description get their full posting fetched | HTTP + Code | 0 |
| 3. Filter: track keywords (only the tracks in the company's Track Fit), excluded titles (intern, internship, trainee, graduate programme, builders program and the like), job location in your markets or remote (taken from the posting, never from the company), posted within 7 days on the board's first-published date (no reliable date: held as "Date unknown: check yourself"), not already in Pipeline (same link, or the same title at that company), keyword blockers (nationals only, a language other than English or Urdu required, no sponsorship; for a UK role, the posting saying it cannot sponsor is "UK: no sponsorship", a company not on the sponsor register is "UK: not a licensed sponsor", and an unclear one is "UK: sponsor unclear, confirm", more than 3 years asked, however it is worded). A language that is only preferred or a plus keeps the role, with Notes "<Language> preferred, not required". Your Job Links skip the track and date checks but not the exclusions or the blockers. Just before any Pipeline row is written, every role except your own Job Links is checked once more: posted within 7 days of Date Added, or it goes to Holds as "Too old (posted <date>)" | Code | 0 |
| 4. Contact search: your **Contact's LinkedIn** and anyone **named in the posting** first, checked through Google. Otherwise the persona ladder: hiring manager and team lead, then recruiter or founder once if nobody was found | Serper + Code | 0 |
| 5. Score each posting against the rubric and list up to three contacts per posting, best first (Groq only; a 429 is retried on Groq, and a role Groq cannot score waits for the next run). The model prefers someone in the role's own function and market over a more senior person in a neighbouring team or another country | LLM | 1 per company |
| 6. Gates: Tier A ≥ 70, Tier B 60–69, else Skip. A model flag holds the role only if it is a hard blocker: a nationality or citizenship, a security clearance, a language you don't speak (the Holds reason names it and quotes the posting), no visa sponsorship where you need it, or more years than `max_years_required`. Any other flag goes to Notes. Every role that passes goes to Pipeline. Its contact must have appeared in the search results; of the contacts that pass, code takes your Contact's LinkedIn or a person named in the posting first, then the role's own function (`contact_functions`), then the role's market | Code | 0 |
| 7. Email and phone lookup for Tier A contacts, within the Hunter budget, then `contact_check`. The budget is the lower of the caps and the credits left divided by the days until Hunter's monthly reset (a free account call at the start of each live run); a contact over budget is LinkedIn only, with a Holds row. A Tier A role with no contact gets one **Hunter Domain Search** (HR or the team's department), and each person it returns is checked on Google first. Tier A contact lookups come first: the Domain Search runs only if at least 2 credits of today's budget are left after them, otherwise it is skipped with a Holds row | Hunter + Serper + Code | 0 |
| 8. Send readiness: `Email` only when Hunter says `valid`, the check is recent and `contact_check` passes; otherwise LinkedIn. Suppressed people and anyone already in Outreach get no draft | Code | 0 |
| 9. Draft a LinkedIn note (≤ 300 characters) and, for the email channel only, an email (≤ 120 words), following your template for the contact's type. A note or InMail still over its limit after two requests to shorten it is built in code from your template (Notes: "draft built from template"). Drafts that break a limit or use a number that is not in your profile are held (Groq first, Gemini if Groq fails) | LLM + Code | 1 per contact |
| 10. Write Pipeline and Outreach rows, update and add Target Companies, then Holds and one Runs row | Excel on OneDrive | 0 |

A company with no fresh matching role costs no LLM calls. A company that is scored costs one call, plus one per drafted contact. A call is repeated on the other model only when the first one errors or returns invalid JSON.

## Your own job links and hiring contacts

Three agent columns in Target Companies let you point the agent at a posting you found yourself.

| Column | What to paste | What the agent does |
| --- | --- | --- |
| `Job Link` | One or more job URLs | **Greenhouse, Lever or Ashby:** finds that job on the company's public board. **LinkedIn:** reads the public job page logged out (see below) or Google's copy of it, then looks for the same title on the company's board to get the full description and real date. **Company careers page:** reads the page's schema.org `JobPosting` data, which most career sites publish for Google for Jobs. |
| `Contact's LinkedIn` | The LinkedIn profile URL from the posting's "Meet the hiring team" box | Looks the profile up through Google, checks it still shows the company, and uses that person ahead of the persona ladder. |
| `Startup` | `Y` | Adds founders to the persona ladder. |

`Job Link` also accepts **Workable**, **SmartRecruiters** and **Pinpoint** jobs, and job pages on **Bayt, GulfTalent, Naukrigulf, Indeed, Welcome to the Jungle (Otta)** and similar boards. The agent reads the page's schema.org data. When a page cannot be read (Indeed usually blocks automated visits), it uses Google's copy of the page instead.

**People named in the posting.** When a posting says "Your recruiter: Jane Doe", "Hiring manager: …" or "reach out to …", or links a `linkedin.com/in/` profile, the agent searches for that person through Google. A name read from the text must match the result and the result must show the company. The person is then used before the persona ladder. The patterns are editable in Config (`posting_contact_patterns`).

Your Job Links are scored even when they are older than 7 days or titled differently from your track keywords, because you chose them. One outside your markets is scored with Market `Other` and a note. A Job Link the agent itself wrote on a row it added from discovery (Notes "Added by the agent from discovery") is not yours: it gets every check. Write "my link" in that row's Notes to make it yours. Eligibility blockers and the fit gate still apply. A Job Link already in Pipeline is never processed again, and a recently researched company with a new Job Link is processed for that link only.

**LinkedIn job pages are read logged out.** For a LinkedIn Job Link, the agent opens the public job page with no account and no cookies. It reads the full description, the posting age ("2 days ago"), the seniority, and the person shown under "Direct message the job poster". That person is checked like anyone named in the posting. When Google has not indexed their profile, LinkedIn's own job page is the evidence. If LinkedIn shows a sign-in wall instead, the agent uses Google's copy of the posting. Turn this off with `read_linkedin_pages: false`. It is a handful of page views a day, at the pace of the run. It never logs in, so your account is not involved, though LinkedIn's terms do not allow automated visits of any kind.

## Daily discovery

Each run starts with a keyword search per market, in the shape of a daily job alert. The searches go to Google (through Serper), restricted to the job boards you use for each market:

| Market | Boards | Keywords |
| --- | --- | --- |
| UAE | Greenhouse, Ashby, Lever, Workable; Bayt, GulfTalent, Naukrigulf, Indeed UAE | Business Analyst, Strategy Associate, Founder's Office, Revenue Operations, Commercial Analyst |
| Saudi Arabia | Greenhouse, Ashby, Lever, Workable; Bayt, GulfTalent, Naukrigulf | same |
| Remote | Greenhouse, Ashby, Lever, Workable; GTME Pulse, Cargo | GTM Engineer, RevOps Analyst, Sales Operations, Growth Operations |
| Qatar, Netherlands, Ireland | Greenhouse, Ashby, Lever, Workable | Business Analyst, RevOps, Revenue Operations |
| UK (discovery from 1 January 2027; UK Target Companies and Job Links are researched now) | Greenhouse, Ashby, Lever, Workable; Welcome to the Jungle (Otta) | Business Analyst, Strategy Associate, Revenue Operations, GTM Engineer |

The first group of each market is the public job boards the agent reads (score-v9 and score-v10), searched over the past month. A role found there is read again from the company's board, matched by its job ID, so the board's own posting date decides freshness (14 days), not Google's. A role the board no longer lists goes to Holds. Google discovery never searches LinkedIn; LinkedIn roles come from the job sources below.

One LLM call a day (temperature 0) turns the results into title, company and location. Code decides what counts as a posting: a board link with a job ID, or a link that matches `discovery.posting_link_patterns`. It keeps a result only when it finds those words in the result itself and the title matches one of your tracks. The company name comes from the board when the search result gives something else, such as a place. Results whose only roles are Market Other, off-track, excluded or senior go to Holds and the company is not added. A role at a company already in Target Companies is added to that company. Otherwise the company is researched in the same run, up to `discovery.max_companies_per_run` (3) new companies and never more than 30% of the day's cap, and added to Target Companies as `Researched` with its Sector marked "(agent: check)" and the board as Careers Page. At the same priority, your own companies go before discovery's. The rest are added as `To research` with their job link, so a later run picks them up. Discovered roles go through the same filters and gates as everything else, including "not nationals only", sponsorship and the posting date. The searches use about 10 of Serper's free 2,500 searches a day (a one-time allowance), so with the contact searches included the free allowance lasts a little under three months. After that, Serper's paid credits are the main running cost.

## Job sources (score-v21, score-v22)

Before discovery, each run collects roles from five more places:

| Source | What it reads | Limit |
| --- | --- | --- |
| Job alert emails | LinkedIn, Indeed, GulfTalent, Naukrigulf and Bayt alerts in your Outlook (read only, each email once) | none |
| Apify LinkedIn | your LinkedIn alert searches, past 24 hours | monthly budget spread over the month |
| Apify LinkedIn company search (score-v31, trial) | your "Google only" targets by name, per market, past 24 hours; only roles at those companies kept | $0.80 a month of its own, taken from the details budget |
| Apify Indeed | 3 of your countries a run, in turn, past 3 days | monthly budget; a second actor for the UK or the UAE after two empty runs |
| JSearch | one UK and one Gulf search | 2 a day, 190 a month |
| LinkedIn, logged out | public job search and job pages | 12 search pages and 20 job pages a day, best-ranked roles first; the first sign-in wall stops it for the day |

Apify stops once the month's usage reaches $4.50 of the free $5. Every role is checked against your tracks, excluded titles and markets before any page is read. The same role from several sources becomes one; the company or board link stays the Job Link and the LinkedIn link goes in LinkedIn URL. Each role's own page is read for its text and date. Found By records where a role came from.

From score-v22 these roles take a role-first path instead of discovery. Each role is checked on its own first: track, excluded and SDR/BDR titles, the senior rule, market, the 7-day freshness rule, US residence, the UK sponsor check, and the company's active-role limit. The roles that pass are ranked in the usual order, and the best 18 a run (`sources.role_first.max_scored`, 15 until 16 Nov) are scored straight from their own text, with no board or Google job search for their company. The rest go to Holds as "Not scored today" and come back on later runs while they are within 7 days. A role is scored only from its full job description. A chosen role with only its alert email's card gets Apify's details actor, within its budget ($0.70 a month since score-v31, about 5 roles a day; it used about $0.55 a month at $1.50); a role nothing could read waits as "Not scored today: no job description yet" and is tried again on later runs, so you can open its link yourself if it interests you. Tier A and B roles go to Pipeline as usual, and their companies are added to Target Companies as Researched, outside the 3-a-run discovery cap. Contacts: the LinkedIn job poster first (free). A Tier A role with no usable poster gets one Google search, at most 10 a run (`contact_serper_cap`), and code picks the person with the usual checks (works there now, in the role's market, the right team). Tier B roles get no contact search. A source that usually finds roles but finds none two runs in a row shows as "source broken" on the Dashboard.

## Batch C2 (score-v23)

Fixes from the first review of a run with every source on, and changes that let more roles reach the model in the same time.

- **Titles.** "Architect" and "grad" titles are excluded, and so is any "engineer" title except GTM, Go-to-Market and RevOps Engineer, Associate Solutions Engineer, Junior or Associate Data Engineer and Analytics Engineer. At a consulting target, tax, audit and assurance titles are skipped.
- **Reading postings.** An age ("be 18 years or over") is not years of experience, and a learning or equipment budget is not the salary.
- **Discovery.** The market comes from the posting's own location. Job aggregators (Jobgether, Lensa and others in `discovery.aggregators`) are not employers. Company names come from the result ("Master-Works", not "Masterworksco"), and a name with a place word is matched to your target ("BDO UK" is BDO). The UAE and Saudi Gulf-board searches, the Remote GTM-board search and the Oman search run every day; the other eight run on Mondays (`discovery.weekly_day`).
- **Role-first.** Years, language, US work authorisation and the company board's own first-published date are checked before roles are chosen, and up to five reserve roles replace any chosen role that drops out later, so `max_scored` roles really reach the model. Only the useful part of each description is sent (about 6,000 characters: the opening, responsibilities and requirements). A role LinkedIn shows as "Reposted" gets "Reposted on LinkedIn" in Notes and ranks after fresh roles.
- **Research load.** A target whose board or careers site the daily check reads is researched again only when the check finds a new matching role; Google-only targets keep the 14-day recheck. A company the job sources added is rechecked only once it has a Tier A row.
- **Fixes of 27 Nov (score-v35).** A pick with no saved job text has its posting read and is scored again before it can be marked APPLY TODAY; if that fails it waits a day and the next row takes its place. A senior or manager title asking for a range of years above three is held. Residence wording ("must already be based in Portugal or Spain", "cannot sponsor a visa") is held in every market. Google redirect links are unwrapped or dropped. The run guard reads the Runs table with a time limit, so a sleeping Mac no longer leaves a run hanging, and the Run link always gets its page. After a pause, inbox tracking reads mail back to the last good run. CVs are built with UTF-8 fonts, so the euro and pound signs read correctly in applicant tracking systems, and `check_cv.py` reads each PDF back to prove it.
- **Groq daily budget (score-v25).** Every run records the Groq tokens it used (Runs: `groq_tokens`, `groq_tokens_day`; `groq_fallback_tokens` for any other Groq model). Groq's limits are per model and its day is the UTC day (05:00 PKT), so the tally follows both. Past 170,000 tokens in a day, no new company is scored: its roles wait in Holds as "Not scored today: model limit" and come back next run, while drafts for roles already scored still run. The Dashboard shows today's tokens and warns past half of the free allowance (about 200,000), so a late Run Now does not stop quietly.
- **Refresh notes link (score-v33, 19 Nov evening).** http://localhost:5681/refresh-notes?date=<date>, opened only on this Mac, checks that day's picks in the tracker and Outlook: a confirmation email moves a pick to Applied, any row you set to Applied or later with no date gets today's date, and each notes.md entry's When line becomes READY (Applied), WAIT (not applied yet) or SKIP (closed). Nothing else in notes.md changes. Closed picks are left out of notes.md when the pack task writes it.
- **Mark sent link (score-v33, 19 Nov evening).** http://localhost:5681/mark-sent?date=<date>&ids=<Pipeline IDs>, opened after the LinkedIn notes are sent, fills Date Sent on those Outreach rows (never over a date you typed) and moves each Pipeline row to Outreach Sent. Unknown IDs are listed.
- **Pay, closed postings and fallbacks (score-v32, 19 Nov evening).** Every job text, title and salary goes through one clean-up (HTML entities, garbled characters such as "Â£", odd spaces and dashes), whatever site it came from. Salary (as listed) has one form: "€56,500 per year", "AED 20,000 to 25,000 per month", "€450 to €550 per day". A missing period is guessed only when the figure leaves no doubt, and says "(period guessed)"; otherwise "(period not stated)". A figure that can't be the salary, such as a yearly figure under 10,000 or a bare number, goes to Notes instead. Pay is read from a system's own pay fields first (Lever, Ashby, Pinpoint, schema.org on own sites), then from the job text, where a learning budget or allowance is never taken for the pay. Every closed posting is now Expired. When LinkedIn stops the open check at a wall, the remaining rows are checked on the company's own posting (up to 20 pages, a site that blocks left alone), and the `(open check)` line counts rows by route. The LinkedIn company search also covers targets whose careers check failed, not only Google only ones, dream and Tier A targets first, inside the same $0.80.
- **Open check and ten picks (score-v30, 19 Nov).** Before choosing picks, each run re-reads the postings of open Pipeline rows (picks first): a LinkedIn page saying "No longer accepting applications" or a company page that is gone or says the job is filled closes a Shortlisted row (Expired since score-v32; older rows may still say Not accepting applications, which counts as closed) and the next row moves up; an applied row only gets a Notes line. Daily picks go to ten (eight plus two backups), filled from fit 80-84 when fewer than ten reach 85, and each pick's CV follows its CV Version. LinkedIn Easy Apply confirmation emails set Applied, and a row you set to Applied with no date gets one. Titles with "leader" are held like head and director, and a posting written in Dutch, German or French counts as needing that language.
- **Fixes from the 18 Nov review (score-v27).** Account Executive titles are always SALES. V.I.E. postings (a French scheme, usually for EU citizens) are held. Three more recruitment agencies are known. A Hunter "not found" answer counts as no email, not an error. All seven daily picks get an application pack (tailored CVs for the top five), and each pick keeps its full job text from day to day.
- **Fixes from the 17 Nov review (score-v26).** Roles past `max_postings` wait in the job-source waiting list instead of being dropped, and come back while within 7 days. Indeed runs one country a run (UK, UAE, Saudi Arabia in turn, 3-day window). Dutch, German and French language requirements written in those languages, nationals-only titles and years written in words are caught before a role is chosen. Recruitment agency postings are held in the UK and capped at Tier B elsewhere. Manager titles with no years stated are Tier B at most; a plain Manager title at a consulting firm is held. A contact's title must name the role's team (or be a recruiter, HR or founder), retail floor titles never count. Drafts are given the target length up front and a short role title.
- **Security clearance (score-v24).** A UK role that asks for SC, DV or another security clearance is held as "Needs UK security clearance" before scoring; a role elsewhere keeps a Notes line. The scoring step also reads eligibility flags the model puts in the wrong place in its answer.
- **Holds.** A role waiting to be scored keeps one row, updated each run with the day it started waiting. Repeated reasons at one company are one row per run ("3 roles", with every link). Once a week (Mondays, live runs only), at the end of the run, rows older than 14 days are saved to a CSV file in the agent's files folder and then removed from the table; auto-fill and runs rows stay, and alumni rows stay for 30 days. One Holds row "(holds archive)" says what moved.
- **Sponsors.** A Companies House record closed after a change of legal form is "Check", not "No", and "licence lost" is reported only when the register itself changes. A new company is looked up on Companies House first and matched to the register by its legal name and town; a "Check" keeps the three closest register names in Notes.
- **Contacts.** On the role-first path, a recruiter or talent partner in the role's market is the contact when no one in the team qualifies. The LinkedIn Queue has a "Find contact" list: Tier A roles with no contact and a LinkedIn people search for the company and team.
- **Bayt.** Any alert email from bayt.com counts.
- **Mac.** `tools/catchup/install_run_awake.sh` keeps the Mac awake while a run is in progress and lets it sleep within 90 seconds of the end.

## Remote and Other roles (score-v10, score-v11)

Remote means a role you can do from `home_country` (Pakistan): remote from anywhere, EMEA, or your region and time zone (`remote_ok_words`). A remote role limited to somewhere outside your markets, such as "Remote - US", "US-CA-Menlo Park" or "AU: Melbourne", gets Market `Other` and a Notes line such as "Australia only: needs Australian work authorisation" (`remote_limited`). From score-v11 a US remote role counts as Remote (`remote_ok_limits`) unless the posting's own text asks for US work authorisation, a US address, US residence or a US time zone (`work_auth_patterns`); those go to Holds as "Needs US work authorisation". The location alone never decides it. Other roles are scored and kept, and come last in priority. Hunter credits and drafts go to roles in your markets first; an Other role gets a lookup or a draft only if credits are left after them, and otherwise its Notes say so.

## Model limits and retries

A model call that comes back with a rate limit (429) or "overloaded" is retried on the same model up to three times, waiting 15, 30 and 60 seconds (`llm.retry_waits`), before the other model takes over. Groq calls are also spaced out to stay under its free tier's 8,000 tokens a minute (`tpm`, `pace`): each call waits its estimated share of a minute first, at most 60 seconds. A company whose roles still could not be scored is not marked Researched, so the next run tries it again, and its roles' freshness counts from the date they were first found.

## Outreach templates and the Ask Variant test

Config holds your playbook's templates, one for hiring managers and one for recruiters. The model keeps each template's structure and wording and replaces only the bracketed parts, using your profile and the posting. Money figures are converted to the role's market currency (AED, SAR and QAR at their pegged rates; PKR at `pkr_per_usd`, a rate with its date that you update now and then), so a UAE note quotes dirhams and a Pakistan note rupees.

The ask at the end of each note is the test. Each template has two asks in Config (`ab_test.asks`): 1 is the playbook's ask and 2 is the one being tested, and the Outreach row's `Ask Variant` says which one the note uses. Each company gets one of them through a fixed FNV-1a hash of the test round and its domain, which is the method in Tim's `assign_test_variant`. The assignment stays the same for the whole round. Start a new round by changing `test_round`. When a new note reads almost the same as an earlier one, its Outreach row says so, because a note sent unchanged twice in a row reads as a mass message.

## Results

The table below comes from the Runs tab of the end-to-end test in [`test/`](test/README.md). The test runs the real workflow in n8n against fictional companies and mocked APIs. Replace it with the Runs row from your first real week. In the test, Groq's simulated rate limit is retried three times before the other model takes over.

| Runs tab field | Test run |
| --- | --- |
| Target Companies | 21 rows: 15 due, 1 researched recently, 1 Parked, 2 suppressed (Suppression tab, Rejected in Pipeline), 1 duplicate, 1 deferred by the cap; 8 Job Links, 1 already in Pipeline |
| Discovery | 7 searches; 7 roles kept; 4 new companies, 3 added to Target Companies |
| Companies researched | 19 |
| With a fresh matching role or a Job Link | 12 |
| Roles scored | 15 |
| Tier A / Tier B | 8 / 3 |
| Pipeline rows (Shortlisted) / with a contact (1 from the Hunter fallback) | 11 / 9 |
| Outreach drafts: by email / LinkedIn only | 2 / 4 |
| Target Companies updated / added | 14 / 3 |
| Holds written (each with a reason) | 21 |
| LLM calls (fallbacks) / Serper searches / Hunter credits used (left) | 29 (3) / 35 / 5.8 (500) |
| Runtime | 112 s (1 s pauses, and retries on a simulated rate limit) |

## Outputs

**Pipeline**: your 24 columns, then Fit Score, Fit Reason, Missing Info, Apply Link, Job ID, Date Source, Found Via, Run ID and Agent Version (prompt versions and models).

**Outreach**: your 13 columns, then LinkedIn Profile, Email, Email Status, Phone, Phone Source, Contact Check, Contact Source, Ask Variant, LinkedIn Note (draft), Email / InMail (draft), Follow-up Sent and Run ID.

**Target Companies**: your 9 columns, then Website Domain, Job Link, Contact's LinkedIn, Startup, Company LinkedIn Name, Last Researched, Careers Platform and Careers Board.

**Holds**: Date, Company, Role, Stage, Reason, Job Link, Domain, Run ID. Stages are `intake`, `auto-fill`, `find roles`, `filter`, `eligibility`, `contact search`, `scoring`, `fit gate`, `email lookup`, `outreach` and `drafting`.

**Runs**: one row per run with the funnel, LLM calls, Serper searches, estimated Hunter credits, the Hunter credits left and runtime (and a row with mode `paused` on a day the agent was paused).

**Dashboard, ControlTbl**: Agent, Paused Until, Changed, Changed By (one row). The exact columns of every table are in [`sample-data/workbook_schema.json`](sample-data/workbook_schema.json), and the end-to-end test checks each row the agent writes against them.

## Editable settings (Config node)

| Setting | Default |
| --- | --- |
| Workbook | `excel_workbook_id` (yours) and `test_workbook_id` (a copy for dry runs); tab and table names |
| Models | Two slots, `gemini` and `groq` (any OpenAI-compatible endpoint fits either). `llm.score` and `llm.discover` = Groq only; `llm.draft` = Groq then Gemini. Gemini's free tier gives about 20 requests a day, so it is kept for drafts (`daily_requests` 18, counted from midnight Pacific when its quota resets, 13:00 PKT in winter; low reasoning, `max_tokens` 12000; Runs `gemini_requests`) |
| Caps | 10 companies a day, 3 scanned postings per company (Job Links extra), 2 Hunter lookups a day for Tier A (Hunter's free plan is 50 credits a month) |
| Target Companies | `targets`: statuses researched first, re-checked after `recheck_after_days` (14; `blocked_recheck_days` 7 for blocked Google only targets) and never; discovered companies added (up to 10 a run) |
| Skip companies | `skip_company_statuses` (Rejected, Withdrawn) within `skip_company_days` (90) |
| Pipeline values | `pipeline_values`: Status, CV Version per tier, market list, Source per job board, Next Action text |
| Drafts | `draft_tiers` (A), `outreach_templates`, `ab_test.asks`, `currency` |
| Discovery | `discovery.searches`: market, location words, keywords and board groups; `tech_tilt_words` added to each search as far as Google's 32-word limit allows; `max_companies_per_run` 3; `posting_link_patterns`; `placeholder_companies`; `ats_sites` (the boards the agent reads, searched first); results from the past month |
| Hunter fallback | `hunter_domain_search`: on, 1 role a day, 2 people (credits) per search, departments per track |
| Named people | `read_posting_contacts`, `posting_contact_patterns`, `posting_contact_stopwords`, `read_linkedin_pages` |
| Freshness | 7 days (board first-published date; checked again before writing) |
| UK sponsor check | `sponsor_check`: markets UK; `max_age_days` 7 (a warning after that); `confirmed` names (brand -> register name); your shortlist's Tier A names and Companies House results; `companies_house` (free API, 60 lookups a run, re-checked every 30 days); `no_sponsorship_patterns` (held) and `right_to_work_patterns` (kept, with a note) |
| Board check | `board_check`: on; Greenhouse, Ashby, Lever, Workable; `mark_expired` (Shortlisted rows no longer on their board become Expired) |
| Tiers | A ≥ 70, B ≥ 60 |
| Rubric | track match 30 and seniority fit 25 (both decided in code), skills overlap 25, domain relevance 20 (the model's points) |
| Markets | UAE, Saudi Arabia, UK, Ireland, Qatar, Netherlands, Pakistan, Remote, then Other; location words and sponsorship need per market; `home_country`, `remote_ok_words` and `remote_limited` decide Remote or Other |
| Tracks | title keyword lists for BA, GTM, STRAT (Strategy & Operations), SALES (Sales / Account Management) and PRODUCT (Product Management, checked at PRODUCT or Multiple companies); `exclude_title_keywords` and `exclude_title_exceptions` (an APM programme is kept); `track_fit_adds` (a GTM company is also checked for SALES roles; Multiple checks every track); `cv_master_by_title` (every track has its own master CV; a product analyst uses the BA CV) and `proof_track` (empty: every track has its own proof point; set it only to make a track borrow another's); `track_scoring` (which profile experience counts as skills and domain, per track) |
| Persona ladder | titles per track for hiring manager, team lead and recruiter; founder for startups |
| Eligibility rules | regular expressions for nationals-only and sponsorship, `languages_spoken` and `languages_watch`, `max_years_required` (3) and `senior_no_years_points` (10) |
| Profile | the only facts the drafts may use (the shipped profile is fictional) |

## Phone numbers

Hunter returns a phone number with some Email Finder results (`phone_number`) and some enrichment results (`phone`), so phone numbers come from calls the agent already makes. The number goes in the Outreach `Phone` column with its source. A number that arrived with an email is marked unconfirmed when `contact_check` did not pass, because it may belong to someone else. When no email is found, the agent still enriches the person by LinkedIn profile to look for a number (`hunter_enrich_without_email`). Hunter often has no number for a person, so expect many rows to say `none found`.

## CV tailoring (on request, in Claude Code)

`.claude/skills/tailor-cv` is a Claude Code skill, not part of the daily run. Ask "tailor my CV for Pipeline ID 12" (or give a job link or paste the posting). It maps the role to a track and its master CV, as listed in your private `profile.md`, and first says whether that master already covers the posting. If it doesn't, or the Pipeline row says `Tailored`, it writes a one-page LaTeX CV from facts in your masters only. Money stays as the masters state it, except fixed figures your profile gives for a market. It compiles the PDF and runs the skill's `check_cv.py`. The checker enforces the template and bullet rules: no pipes or double dashes, 12 to 14 bullets with a metric in the first six words, 30 to 40% bolded, the section order Summary, Professional Experience, Skills, Education, one page and no LaTeX warnings, and it reads the PDF's text back so €, £, $, %, dashes and bullets come out as themselves (27 Nov). The skill holds no personal data; your profile and CVs live in `private/cv/`, which is never committed. It needs `pdflatex` (BasicTeX on a Mac).

After `check_cv.py` passes, `ats_check.py <cv.pdf> <job_description.txt>` reads the PDF the way common applicant tracking systems do and scores it against the posting's keywords out of 100 (75+ pass, 60-74 warn, under 60 fail). It lists the missing required and nice-to-have keywords and sorts each one: reword what the CV already shows, add what the master CVs support, or ask. It approximates common parsers; no checker matches every ATS. It runs locally and sends nothing.

## Model comparison

`eval/compare_models.mjs` runs the same prompt builders, gates and draft checks as the workflow on a calibration set. It reports agreement with your tiers, eligibility blockers caught, contact picks, the valid-JSON rate, draft checks, a 1–5 draft rating that you fill in, latency and cost per company. Paid models are skipped unless you pass `--allow-paid`, and the script prints a cost estimate first. The repo ships a synthetic set of 10 companies in the format of Tim's `score_company_icp.expected.json`; keep your own labelled set private. See [`calibration/README.md`](calibration/README.md).

## Repository contents

```
workflow/job_search_agent.json   The workflow: import into n8n
src/nodes/                       Code-node sources (build with: node src/build.mjs)
tools/upgrade_tracker.py         Makes your tracker workbook ready for the agent (tables, agent columns, new tabs)
tools/catchup/                   macOS: catch-up run after sleep, keeping the Mac awake, the Run and Pause shortcuts
tools/check_workbook.mjs         read-only check that a workbook still fits the agent (tables, headers, drop-downs)
.claude/skills/tailor-cv/        Claude Code skill and its checkers (check_cv.py, ats_check.py): tailor a CV to one role, on request
sample-data/                     Workbook template with fictional rows, the table schema, demo output
docs/SETUP_GUIDE.md              Setup, step by step, and troubleshooting
calibration/                     Synthetic calibration set and format notes
eval/                            Model comparison script and model list
test/                            Mock APIs and an end-to-end test in a real n8n
assets/                          Architecture diagram
```

## Quick start

1. Prepare the workbook: `python3 tools/upgrade_tracker.py your_tracker.xlsx your_tracker_agent.xlsx`, or start from `sample-data/job_search_tracker_template.xlsx`. Upload it to OneDrive, and upload a second copy of the template for dry runs.
2. Install Node.js 24 or later, run `npx n8n`, and open http://localhost:5678.
3. Get free API keys for Groq, Gemini, Serper and Hunter.io.
4. Import `workflow/job_search_agent.json`.
5. In **Config**, paste both workbook IDs, your profile and your templates, then connect the credentials (the Microsoft one is described in the setup guide).
6. Click **Execute workflow** for a dry run: no Hunter calls, and rows go only to the test copy. Activate the workflow for the daily run.

## Responsible use

- Only public job-board JSON, public job pages and public Google results are read. The agent never logs in to LinkedIn.
- Every message is a draft. Send LinkedIn messages by hand.
- Keep the Suppression tab current, honour opt-outs and follow local data-protection law.
- The workflow files contain no credentials and no personal data. Do not commit keys, your real profile, your real workbook or real contact data.

## Limits

- Companies whose careers site the agent cannot read (`Careers Platform` = Google only: a bot check, a block, or a page with no job data) depend on Google results, which give weaker dates and locations.
- Careers sites are read politely: one request at a time per site with a pause, small pages, newest first, and the details of only a few on-track roles a day. A large company's list is partial, so a careers-site role is never marked Expired.
- Pinpoint's public feed has no posting date, so from score-v11 a Pinpoint role goes to Holds as "Date unknown: check yourself" (`trust_first_seen_dates: false`), once per link. A location of "Remote/<country>" is read as that country. A fully remote role listed with a city outside your markets is scored, with a note in Notes to check that it is open to you.
- Discovery only sees what Google has indexed. On the boards the agent reads, the board's own date counts; on other boards a result's date is Google's date for the page. When the full description cannot be read (Indeed, a LinkedIn sign-in wall, or a page without job data) and the same role is not on the company's own job board, the role is held as "check yourself" with its link instead of being scored. Your own Job Links are still scored from Google's snippet, with a line in Notes saying so; one that scores under 60 is held as "check yourself" with its link instead of a Skip.
- Names read from posting text use simple patterns ("Your recruiter: …"). Unusual wording is missed, and every name must still match a LinkedIn result that shows the company.
- Hunter often has little data on mid-size Gulf companies, so the Domain Search fallback finds someone only some of the time.
- Google's LinkedIn snippets can be out of date, so check a profile before reaching out.
- Keyword blockers can miss unusual wording. The model's eligibility flags cover some of these cases, and the calibration set measures how many. A degree that accepts "or a related field" counts as met, and the kind of experience a posting asks for (domain, industry, tools) lowers the fit score rather than holding the role.
- Target Companies rows are updated by matching the `Company` cell, so keep company names unique there and keep formulas out of that tab (the update rewrites the tab's values).
- Free tiers have daily limits, which is why the caps exist.

## Credits and licence

MIT. See [LICENSE](LICENSE). The gates, prioritisation, readiness rules, Ask Variant assignment and the scoring prompt are adapted from Tim Scheuer's GTM Architecture Kit (MIT); its notice is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Built by **Syed Abdul Muiz Bokhari**.
