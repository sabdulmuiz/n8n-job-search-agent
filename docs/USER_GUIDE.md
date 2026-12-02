# Using the agent from Excel

This guide is for day-to-day use, once the agent is set up ([SETUP_GUIDE.md](SETUP_GUIDE.md)). Everything happens in your Job Search Tracker workbook and in two Mac shortcuts.

## What the agent does

Every morning at 07:43 the agent researches the companies in Target Companies. It adds roles that fit to Pipeline, drafts messages in Outreach, and explains every skip in Holds. It never sends anything: you review each draft and send it yourself.

## Colour legend

Header colours show who fills each column.

| Colour | Meaning |
| --- | --- |
| Green | You update it |
| Navy | Filled when the row is created; edit only if wrong |
| Teal | You or the agent (the agent fills it if it is empty) |
| Grey | Agent only. Cells in these columns have a very light grey fill |
| Light grey, dark text | Formula |

| Tab | Green | Navy | Teal | Grey | Formula |
| --- | --- | --- | --- | --- | --- |
| Pipeline | Status, Applied Date, Outreach Date, Interview Date | ID, Date Added, Company, Role, Track, Market, Tier, Source, Job Link, Posted Date, Visa Sponsored?, Salary (as listed), CV Version, Contact Name, Contact Role, Contact Email / LinkedIn | Next Action, Notes | Fit Score, Fit Reason, Missing Info, Apply Link, Job ID, Date Source, Found Via, Run ID, Agent Version, Found By, LinkedIn URL | Follow-up Due, Days Since Applied, LinkedIn Job Link |
| Outreach | Date Sent, Replied?, Reply Date, Outcome, Follow-up Sent | Name, Company, Their Role, Type, Market, Channel, Linked Pipeline ID | Notes | LinkedIn Profile, Email, Email Status, Phone, Phone Source, Contact Check, Contact Source, Ask Variant, LinkedIn Note (draft), Email / InMail (draft), Run ID | Follow-up Due |
| Target Companies | Company, Market, Sector, Track Fit, Job Link, Contact's LinkedIn, Startup | | Status, Careers Page, Hires Expats / Sponsors?, Contact Found?, Notes, Website Domain, Company LinkedIn Name | Last Researched, Careers Platform, Careers Board | |
| Holds, Runs | | | | all | |
| Suppression | all | | | | |

Job Link and Apply Link in Pipeline, and LinkedIn Profile in Outreach, hold the plain web address. To open one, select the cell, copy it and paste it into your browser; or Cmd-click it if Excel has turned it into a link. The agent writes plain addresses because Excel copies a link formula into every empty cell of its column. LinkedIn Job Link is the one exception that is safe: the same formula in every row, which shows "LinkedIn" as a clickable link when LinkedIn URL has an address and stays empty otherwise. Found By says where the agent found the role (for example "LinkedIn alert, Apify Indeed").

## Daily routine

1. **Pipeline.** Read today's rows (Status `Shortlisted`). Tier A roles get a tailored CV (`/tailor-cv` in Claude Code); Tier B roles use the track's master CV (BA, GTM, STRAT, SALES or PRODUCT, shown in CV Version). Apply, then set Status to `Applied` and fill Applied Date.
2. **Outreach.** After applying, send the draft in LinkedIn Note (draft), or the email or InMail in Email / InMail (draft). Edit it first if it needs it. Then fill Date Sent. Later, fill Replied?, Reply Date and Outcome.
3. **Holds.** Open the links on rows with Stage `check yourself`: these are roles the agent could not read fully (a bot check, a sign-in wall, or only Google's snippet). Decide yourself whether to apply. Rows with Stage `not scored` are roles from your job alerts and other sources that passed every check but were not among the best 15 that day, or whose job description could not be read yet; the agent tries them again on later runs while they are within 7 days, so you can leave them.

Notes that start with "Check" ask you to confirm something the agent filled in or flagged. Two Notes come from the seniority rule: "Years not stated" (a junior-level title with no years asked) and "Senior title, years not stated: check the level". A Note such as "German preferred, not required" means the role prefers a language but does not require it; these roles come after English-only roles of the same tier, and get contact drafts after them.

**Tracks.** The title decides the track: BA (business, risk, commercial, pricing, insights analyst and similar, and commercial finance), GTM (RevOps, GTM engineering and operations, CRM analyst, partnerships associate), STRAT (Strategy & Operations: strategy, strategy and program, business operations, bizops, founder's office, product operations where PRODUCT is not checked) SALES (account manager, account management specialist, account executive, business development, merchant onboarding and acquisition, SDR, BDR, customer and merchant success) and PRODUCT (associate, junior or plain product manager, APM, product analyst, product associate, product operations). Pricing analyst, manager and associate titles are BA. Keywords ignore brackets and punctuation: "Risk (Data) Analyst" matches "risk analyst". Internships, trainee roles and graduate or builders programmes are never added; an APM programme is kept. SALES roles use the GTM CV (CV Version GTM); product manager roles use the STRAT CV and product analyst roles the BA CV. A senior, lead or principal title with no years stated reaches Tier B at most. Senior, lead, principal, staff, head of, director and group product titles, and senior or lead account managers, go to Holds before scoring ("Senior product title: you target 0-3 years").

**One active role per company.** A company has one active Pipeline row at a time (any Status but Rejected, Ghosted, Withdrawn or Expired). Other roles there that pass go to Holds as "Another role at <company> is active (Pipeline ID x)", with the link, and get no draft or Hunter lookup. When several pass in one run, the highest fit is kept. Set the active row to Rejected, Ghosted or Withdrawn and the next research of that company scores the held roles again and keeps the best. Your own Job Links are always taken. A short list of dream targets, kept in your private notes, may have two active roles.

**Drafts and the contact's team.** A draft names a team as the contact's own only when the contact is your Contact's LinkedIn or a person the posting names. For anyone else, "on your team" becomes "at <company>" and a line that gives them a team is removed (Notes say so).

**Tech companies first.** Fill in Sector in Target Companies. A company whose Sector names SaaS, fintech, payments, AI, data, tech, e-commerce, marketplace, proptech or HR tech has its roles listed first within each tier, and gets contact drafts and Hunter credits first. The fit score is not changed. Companies added by discovery have no Sector until you fill it in.

## Target Companies: what to type

| You want to | Fill in |
| --- | --- |
| Add a new company | Company, Market, Track Fit (BA, GTM, STRAT, SALES, PRODUCT or Multiple; GTM also covers SALES roles; PRODUCT roles are checked only for PRODUCT or Multiple), Sector, and Status `To research` |
| Have one job scored | Job Link (one or more links, separated by spaces) |
| Contact a particular person | Contact's LinkedIn (their LinkedIn profile link) |
| Include founders in the contact search | Startup `Y` |
| Stop researching a company | Status `Parked` |

For a UK company the agent sets Hires Expats / Sponsors? from the GOV.UK sponsor register every run: Yes (licensed Skilled Worker sponsor, A-rated, company active), No, or Check (several possible register names, or the company status is not known yet). The register name and the reason are in Notes as "[UK sponsor <date>: ...]". For a Check company, tell Claude Code the right register name once; it is saved and not asked again. A UK company that is No is not researched.

Careers Platform and Careers Board name the system behind a company's careers site (Workday, SAP SuccessFactors, Oracle, iCIMS and others, or a job board such as Greenhouse) and the site the agent reads. The agent reads that site directly every day. When a site shows a bot check or blocks the agent, the row becomes `Google only`, with the date and the site in Careers Board, and the agent uses Google for that company. To try a site again, clear both cells or type the platform back.

The agent fills an empty Website Domain, Careers Page and Company LinkedIn Name when it can, and adds "filled by agent: check" to Notes. It never overwrites a value you typed. Keep formulas off this tab: the agent writes it back as values.

## The control box and the Run and Pause buttons

The control box is on the Dashboard: a label in G1 and the table (`ControlTbl`) in G2:J3.

| Agent | Paused Until | Changed | Changed By |
| --- | --- | --- | --- |
| On or Paused | a date, or empty | when it last changed | `button`, `auto-resume`, `setup` or blank when you change it by hand |

- **Run agent now** (the green button, or the **Run Job Agent** shortcut) starts a run straight away and switches the agent back On. A notification says "Started", "Already running" or "n8n not reachable". Results reach the workbook in about 20 minutes. This run does not replace the next morning's run.
- **Pause agent** (the amber button, or the **Pause Job Agent** shortcut) asks "Pause until?". Pick a date, or choose **Until I press Run**. The morning runs stop, and the Runs tab shows one `paused` row a day. On the date you picked, the agent switches itself back On and runs that morning.
- You can also change the Agent cell to On or Paused by hand, from Excel on your phone too. The next run reads it.
- A pause does not stop a run that has already started.

The buttons need the Mac to be on, with n8n running and the workflow published. They work from Excel on the Mac. On another device, change the Agent cell instead.

**Button links.** Link each shape (right-click, **Link**) to:

- Run: `shortcuts://run-shortcut?name=Run%20Job%20Agent`
- Pause: `shortcuts://run-shortcut?name=Pause%20Job%20Agent`

**Shortcuts on the Mac.** Both shortcuts are in the Shortcuts app. To reach them quickly:

- **Dock:** in Shortcuts, select the shortcut, then **File → Add to Dock**.
- **Menu bar:** open the shortcut, click the **i** (Shortcut Details) and tick **Pin in Menu Bar**.
- **Keyboard:** in the same panel, click **Add Keyboard Shortcut**. Suggested: Control-Option-Command-R for Run and Control-Option-Command-P for Pause.

The shortcuts run a small script on your Mac (`~/.job-search-agent/agent_control.sh`), which holds no password and reads the private token from a file only you can read. Shortcuts needs **Settings → Advanced → Allow Running Scripts** turned on.

## Ask Variant

Each company gets one of two asks at the end of the note, fixed for the test round. Outreach shows which one in Ask Variant.

| Contact | 1 | 2 |
| --- | --- | --- |
| Hiring manager | "Would you be open to a 10-minute call this week?" | "Could I send you my CV directly?" |
| Recruiter | "Happy to send a CV if you're working on anything similar." | "Are you working on any roles like this that I could be considered for?" |

Compare reply rates for 1 and 2 on the Dashboard once enough notes have been sent. The Dashboard's reply rates count only messages sent more than 7 days ago; a reply is Replied? = Yes or an Outcome that means they answered (Positive reply, Not hiring now, Referred me, Call booked, Interview, Rejected). The low-reply warning waits for 20 such messages.

## Markets and money

Markets in priority order: UAE, Saudi Arabia, UK, Ireland, Qatar, Netherlands, Pakistan, Remote. Drafts quote money in the role's currency: AED, SAR, QAR, PKR for Pakistan (at the rate in Config, `pkr_per_usd`, with its date), US dollars otherwise.

## Never do

- Rename tabs, tables or column headers.
- Add formulas to Target Companies.
- Put anything above the tables (each table's header stays in row 1).
- Edit the TEST workbook by hand. Dry runs write there.

If you change the workbook's layout, ask Claude Code to run `node tools/check_workbook.mjs`. It reads both workbooks and lists anything the agent would trip over.
