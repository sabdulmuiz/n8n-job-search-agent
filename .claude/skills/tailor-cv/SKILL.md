---
name: tailor-cv
description: Tailor a one-page, ATS-friendly LaTeX CV (Jake Gutierrez template) to a job description, using only the candidate's real master CVs. Use when asked to tailor a CV, or when a job-tracker row says CV Version "Tailored".
---

# Tailor CV

Produce a one-page, ATS-optimised CV in LaTeX for one job description (JD), built only from the candidate's real master CVs. Act as a senior recruiter who knows ATS systems (Workday, Greenhouse, Lever, iCIMS) and AI screening: the CV must rank well in automated pipelines and read well to a human.

## 1. Find the candidate's data

All personal content lives outside this skill, so the skill can be shared publicly.

- In a project folder: read `private/cv/` (or the folder the user names):
  - `profile.md`: name, phone, email, header location rules, education, background, target roles and markets, the track-to-master mapping, and the fixed currency figures.
  - `masters/*.tex`: the master CVs. They are the only source of truth.
  - `achievements.md` (optional, git-ignored): extra real achievements not yet in a CV. Read it whenever it exists. Its own opening rules say which sections may be used, and its section 3 records how conflicts between old CVs were settled: follow those settlements, and never use anything it says to leave out.
- In a chat or Claude project: use the master CVs and profile attached to the chat or project.
- If no master CVs can be found, stop and ask for them. Never write a CV from memory.

## 2. Get the job description

Accept any of: pasted JD text, a job link (read the posting), or a job-tracker row ID (read the role's Job Link from the tracker). Note the company, role title, location/market and the JD's main requirements and keywords.

## 3. Decide: master or tailored

Map the role to a track using `profile.md` (for example BA, GTM, STRAT, SALES, PRODUCT, each with a master CV).

- If the mapped master already covers the JD's main requirements and keywords well, recommend sending that master as it is. Say which file and why, in two lines, and stop unless the user asks to tailor anyway.
- Tailor when the JD stresses skills, domains or keywords the master underplays, or when the role sits between two tracks.
- If the tracker row already says "Tailored", tailor without asking.

## 4. Source-of-truth rules (never break these)

- Tools: list only tools the private files allow. The answer bank's tools section (`private/Applications/answer_bank.md`, section 9) and `achievements.md` decide what may be claimed and how it is named (a tool may be allowed only under a broader name). They win over an older master CV.
- Use only experiences, metrics, tools and facts that appear in the master CVs, `achievements.md` (as its own rules allow) or `profile.md`. Never invent, inflate or combine numbers. Where `achievements.md` settles a conflict between figures, use the settled figure.
- Money: use the currency rules in `profile.md`. A role in a market listed there (UAE, Qatar, Saudi Arabia, Oman, UK, Ireland, Netherlands, Pakistan) uses that market's fixed figures from the table, exactly as written (in LaTeX, `\texteuro{}` for € and `\pounds{}` or the £ character for £, with the encoding packages in section 5; AED, SAR, QAR, OMR and PKR as plain codes). Remote roles and every other figure stay as the masters state them (USD). Never convert a figure yourself. `check_cv.py` fails a CV with any other non-USD figure.
- Do not mention visa, sponsorship or work-authorisation status unless the user asks.
- Do not add a LinkedIn link, photo, age or other personal details beyond the header in `profile.md`.
- Header location: follow the rule in `profile.md` for the role's market (for example one city for UK roles, another for the rest).

## 5. Format: Jake Gutierrez's template

Start from the preamble of the candidate's master CVs (they already use the template with the required changes). Replicate exactly:

- Computer Modern, letterpaper, 11pt (12pt only as the last fill step in section 6a; never smaller than 11pt). Margins: oddsidemargin -0.5in, evensidemargin -0.5in, textwidth +1in, topmargin -0.5in, textheight +1.0in. Never change them.
- `\titleformat` with `\scshape\raggedright\large`, `\titlerule`, `\vspace{-4pt}` above and `\vspace{-5pt}` below.
- `\resumeSubheading` with `tabular*` at `0.97\textwidth`; keep its `\vspace{-7pt}` and `\vspace{-2pt}`.
- Bullets (21 Nov 2026): use exactly these three definitions, whatever the master's preamble says. Bullets then sit one line apart, the same as a bullet's own wrapped lines:

  ```latex
  \newcommand{\resumeItem}[1]{\item\small{#1}}
  \newcommand{\resumeItemListStart}{\begin{itemize}[itemsep=0pt,parsep=0pt,topsep=4pt,partopsep=0pt]}
  \newcommand{\resumeItemListEnd}{\end{itemize}\vspace{-5pt}}
  ```

  The masters' older `\resumeItem` put a space and `\vspace{-2pt}` after the text: that left a blank line under any bullet whose text filled its last line, and their plain `itemize` added about 2pt between bullets.
- `leftmargin=0.15in` for experience and skills lists; `\tiny$\bullet$` via `\labelitemii`.
- `\pdfgentounicode=1` and `\input{glyphtounicode}` always present.
- Encoding (27 Nov 2026; Muiz 23 Nov: the euro sign was read as "¿"): the file is UTF-8, and these five lines come right after `\documentclass`, before the other packages:

  ```latex
  \pdfinterwordspaceon
  \usepackage[T1]{fontenc}
  \usepackage[utf8]{inputenc}
  \usepackage{lmodern}
  \usepackage{textcomp}
  ```

  Latin Modern is the outline version of Computer Modern: the look does not change, and €, £, $, %, accented letters (Türkiye), the date dash and bullets come out of the PDF as themselves. `\pdfinterwordspaceon` writes real spaces between words, so a reader never runs the words of a tight line together. `check_cv.py` reads the PDF's text back and fails a CV where any of them differ, or where "¿" or "�" appears.
- Never change margins, font, any other `\vspace` value, column widths, `leftmargin` values, the other command definitions or package imports (apart from the five encoding lines above). The font size changes only as section 6a says.

The four required changes from Jake's original:

1. Justified body text: no `\raggedright` in the preamble. Section headers stay ragged right through `\titleformat`.
2. Section order: Header, Summary, Professional Experience, Skills, Education (always last).
3. Header: contact items separated by `\hspace{14pt}` only. No LinkedIn. Email as plain text, not a link.
4. Zero `|` characters and zero `--` sequences anywhere in the file. Use `\textendash{}` or rephrase.

If the content runs past one page, cut content (fewer bullets, sharper wording, drop a less relevant role). Never compress the formatting. If it ends well short of the page, fill it as section 6a says.

## 6. Structure

```latex
\begin{center}
    \textbf{\Huge \scshape <NAME>} \\ \vspace{1pt}
    \small <PHONE> \hspace{14pt} <EMAIL> \hspace{14pt} <City, Country>
\end{center}
```

- **Summary:** `\section{Summary}` then `\small{...}`. 2–3 sentences of prose, no bullets: the target role type, years or breadth of relevant experience, key domain strengths, and one standout metric. Use the job ad's exact title in the summary only when it truthfully describes him (answer bank 12b, 27 Nov 2026); otherwise name the role type in his own true words ("commercial analyst", not "Senior Revenue Operations Manager"). **UK roles only (3 Dec 2026, Muiz's wording):** the summary includes the exact sentence "Have the right to work in the UK." (in the summary only: never in a bullet, Skills or anywhere else, and never on LinkedIn). A CV for any other market never has it. Put a comment line `% Market: <market>` (for example `% Market: UK`) just before `\begin{document}` in every CV, so `check_cv.py` knows the market (or pass `--market UK`); it fails a UK CV without the sentence and any other CV with it.
- **Professional Experience:** `\resumeSubheading{Job Title}{Dates}{Company}{Location}` per role. Dates as `Mon YYYY \textendash{} Mon YYYY` or `Mon YYYY \textendash{} Present`; the independent project the masters date "Oct 2026" is written `Oct 2026 \textendash{} Present` (21 Nov 2026). 2–4 bullets for each of the two most recent roles, 2–3 for older roles, 10–16 bullets in total. One `\resumeItem` per line, and no blank lines between `\resumeItemListStart` and `\resumeItemListEnd`.
- **Skills:** one itemize block (`leftmargin=0.15in, label={}`) with `\textbf{Technical Skills}{: ...} \\ \textbf{Soft Skills}{: ...} \\ \textbf{Tools \& Technologies}{: ...}`, and, when section 6a needs it, `\\ \textbf{Certifications}{: ...}`.
- **Education:** last, with `\vspace{4pt}` between entries.

## 6a. Fill the page

The text should end 93–95% of the way down the page: the bottom margin starts at about 95.5%, so a full page is about 95%. `check_cv.py` measures it (its `FILL` line) and fails a CV under 90% or over one page. Fill in this order, and stop as soon as the target is reached:

1. More relevant bullets: up to 4 for each of the two most recent roles and 3 for older ones, from the master CVs (another master's bullet counts, but never the same fact twice) and `achievements.md`.
2. A Certifications line in Skills, with real certifications only, from `achievements.md` (PL-300 only as "PL-300 Power BI (in progress)"); pick the two or three that fit the JD. A Projects section only for a real project that is not already a role in Professional Experience.
3. Only then the font size: change `11pt` to `12pt` in `\documentclass`. It adds about 15% to the page height, so cut the least relevant lines (a weak bullet, the Certifications line) until the CV fits one page and is still at or above 90%. Never go below 11pt and never change margins or negative `\vspace` values to make room.

Never invent content to fill space: every line must come from the master CVs, `achievements.md` or `private/Applications/answer_bank.md`.

## 7. Bullet rules

- Every bullet has a quantified impact: a number, percentage, currency, volume, timeframe or measurable outcome.
- Start with a strong, specific action verb. Never start with a number.
- Put the metric within the first 6 words.
- Point → Action → Result.
- Short, clean, not repetitive. No opening verb or close synonym more than twice in the whole CV.

- **CAR (3 Dec 2026, applies once Muiz approves the new masters; use it now for every new bullet):** each experience bullet is Challenge, Action, Result in one line: a strong verb first, the action, then the result. Put a number in the result wherever the master CV or `achievements.md` already has one. Never invent a number or a tool: the master CV wins on facts, and `achievements.md` only fills gaps. Lead the most recent analytics role with the analytical work (forecasting, CRM reporting, pipeline analysis, data products); sales outcomes support those bullets.

## 8. Bolding rules

- Bold (`\textbf{}`) only standout metrics or short result phrases, 1–3 words each.
- About 30–40% of bullets contain any bold. If a bullet has 2 numbers, bold at most 1.
- Never bold whole bullets, phrases over 3 words, action verbs or company names.
- Squint test: the bold words alone should tell a story of measurable impact.

## 9. Tailoring logic

- Don't copy, paraphrase or mirror the JD's own bullet wording. The JD says what they want; the CV proves the candidate already delivers it, using real achievements from the masters.
- Weave the JD's keywords naturally into the summary, bullets and skills.
- Keep only high-signal, relevant experience; cut roles that don't serve this JD.
- Job titles may be adjusted slightly to match the JD (for example "Sales Assistant" → "Sales & Customer Engagement Associate"), but must stay realistic. Never add a company type, industry or region after the title.
- Standard `\section{}` headers only. No tables beyond the `\resumeSubheading` structure; no graphics, icons, columns, sidebars or colour.

## 10. Output and checks

1. Write the complete `.tex` file. In a project folder, save it as `private/cv/tailored/<Company>_<Role>_<YYYY-MM-DD>.tex`, with the company name in one word (`HarbourLine`). In a chat, give the full file.
2. If `pdflatex` is available, compile it (twice) in a temporary folder, so only the `.tex` and the PDF are left in `tailored/`. `check_cv.py` does this. The PDF is named `<PDF name>_<Company>_<YYYY>.pdf`, where `<PDF name>` is the "PDF name" line in the profile; if that name is taken by another CV, add `_2` (then `_3`). The `.tex` keeps the role title, and its last line, `% PDF: <file name>`, links it to its PDF, so a rebuild replaces the same file. It must compile with zero errors and zero warnings, apart from the template's own small-caps font warning, and fit exactly one page. In a chat with no `pdflatex`, give the `.tex` and tell the user to compile it in Overleaf, and say it has not been checked. In this project (and in the pack task) a CV that has not been built and checked is never handed over or used.
   - Look at the PDF. It should read cleanly, with bullets one line apart and the page full. Reword to remove one-word last lines (for example a lone "leads.") and words split across lines with a hyphen, in bullets and in Skills; a shorter wording from another master is the easiest fix. Each change can move the fill, so run the check again after it.
3. Before handing it over, check and fix. In this project `check_cv.py` sits next to this skill: run `python3 check_cv.py <file.tex>` on every new or changed CV, fix every FAIL, and run it again after each fix until it ends `RESULT: PASS` (exit code 0). It reads the PDF's text back, so €, £, $, %, AED, PKR, accented letters, dashes and bullets are checked as an ATS reads them. A CV that still fails is never handed over or put in a pack: say which check fails. Only in a chat without the script, check by hand:
   - one page
   - zero `|`, zero `--`
   - 10–16 bullets; 2–4 for the two most recent roles, 2–3 for older ones
   - text ends at 90% of the page or lower (target 93–95%), bullets one line apart, 11pt or 12pt
   - every bullet has a metric, starts with a verb, and none starts with a number
   - no opening verb used more than twice
   - bold in 30–40% of bullets, 1–3 words each
   - every number and claim appears in the source files, and money follows the currency rules
   - header location matches the market rule
   - email is plain text and there is no LinkedIn in the header
4. ATS check (27 Nov 2026). After `check_cv.py` ends `RESULT: PASS`, save the job description as `job_description.txt` (in the pack folder, or next to the `.tex`) and run `python3 ats_check.py <cv.pdf> <job_description.txt> --title "<job title>"`. It reads the PDF the way common ATS parsers do (Workday, Greenhouse, Lever, Taleo style), checks contact, headings, roles and education are recognised, and scores the CV against the job description's keywords out of 100 (hard skills and tools 45, job title 15, required items 15, other terms 10, parsing 15): 75+ pass, 60–74 warn, under 60 fail. Its last line is `ATS score NN (pass/warn/fail), missing: ...`. It approximates common parsers; no checker equals every ATS.
   - Missing keywords (Muiz, 27 Nov: "missing keywords should be added to the tailored CV if they are relevant"). For every missing keyword, required ones first, even on a pass, sort it (the script suggests a sort; you decide):
     a. He did it, but the CV words it differently (job description "pipeline management", CV "pipeline forecasts and reports"; "stakeholder management", CV "C-suite buyers"): reword the real bullet, the summary or the Skills line in the job description's words. Always do this.
     b. The master CVs, `achievements.md` or `answer_bank.md` sections 9, 12 and 12b have it, but this CV does not: add it in a real sentence (a bullet, the summary or the Skills line).
     c. Not supported anywhere (a tool or experience he hasn't stated): do not add it. List it as "ASK MUZ: do you have <keyword>?" in answers.md. Once Muiz says yes in chat, the planner records it in answer_bank.md section 12 and it counts as (b) from then on.
     d. Answered No in `answer_bank.md` (12b, 27 Nov 2026: Jira, Agile, UAT, user stories, Visio, Confluence, CRM administration, 6sense, Gong, Outreach, Gainsight): never add it and never ask again; list it as a gap. `ats_check.py` marks these `(d)`. BigQuery is a Yes (12b): add it where relevant, next to SQL. Since 28 Nov 2026 12b also answers No for technology roadmap / IT strategy work, budgeting (owning or planning a budget) and Alteryx. Since 3 Dec 2026: the cloud certification is dropped: never mention any cloud certification on a CV or form, and never ask about it again (`check_cv.py` fails a CV that mentions one). Clay, Apollo, Zapier and SAS are Yes: add them where relevant and true. CPQ, Looker, Figma / wireframing, payments reconciliation, Make, Marketo, Microsoft Dynamics, Databricks/PySpark, Microsoft Clarity / A-B testing tools, Airtable and ChatGPT (as a named tool) are never claimed: list them as gaps (Looker: say he uses Power BI and can pick up Looker quickly).
   - Never keyword-stuff: no lists of terms without context, no repeating a term to raise the score, no hidden or white text, no tool or experience he hasn't stated. Every section 7–8 rule still applies.
   - If the result is warn or fail, re-tailor with these rules (at most 2 more passes). After each pass run `check_cv.py` again (it must still end `RESULT: PASS`) and then `ats_check.py`. Keep the version with the higher ATS score among those that pass `check_cv.py`. A CV that fails `check_cv.py` is never handed over, whatever its ATS score.
5. Report briefly: the file path, the page fill (`FILL` line), the ATS line, which master(s) it drew from, the main JD keywords covered, any JD requirement the candidate's real experience doesn't cover (don't invent it), and the result of the checks.
