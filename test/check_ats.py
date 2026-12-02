"""Checks tailor-cv's ats_check.py (27 Nov 2026) on a made-up CV and made-up job descriptions.

A matching job description scores 75 or more, a mismatched one under 60, a CV without its Skills heading fails parsing,
acronyms match their long forms, and a missing keyword is sorted into reword / add / ask.
Needs pdflatex and macOS (or pdftotext / PyMuPDF). Usage: python3 test/check_ats.py
"""
import importlib.util, pathlib, shutil, subprocess, sys, tempfile

R = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("ats_check", R / ".claude/skills/tailor-cv/ats_check.py")
ats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ats)

PRE = r"""\documentclass[letterpaper,11pt]{article}
\pdfinterwordspaceon
\usepackage[T1]{fontenc}
\usepackage[utf8]{inputenc}
\usepackage{lmodern}
\usepackage{textcomp}
\usepackage[margin=0.6in]{geometry}
\usepackage{enumitem}
\usepackage{titlesec}
\input{glyphtounicode}
\pdfgentounicode=1
\pagestyle{empty}
\titleformat{\section}{\scshape\raggedright\large}{}{0em}{}[\titlerule]
\newcommand{\resumeItem}[1]{\item\small{#1}}
\newcommand{\role}[4]{\item\begin{tabular*}{0.97\textwidth}[t]{l@{\extracolsep{\fill}}r}\textbf{#1} & #2 \\ \textit{\small#3} & \textit{\small #4}\end{tabular*}}
\begin{document}
"""
BODY = r"""\begin{center}{\Huge \scshape Jordan Sample} \\ \small +44 7700 900123 \quad jordan.sample@example.com \quad Leeds, United Kingdom\end{center}
\section{Summary}
Revenue Operations Analyst with 3 years in B2B SaaS, building Salesforce reports, pipeline forecasts and Power BI dashboards for sales leaders.
\section{Professional Experience}
\begin{itemize}[leftmargin=0in,label={}]
\role{Revenue Operations Analyst}{Jan 2024 \textendash{} Present}{Northwind Analytics}{Leeds, United Kingdom}
\begin{itemize}
\resumeItem{Built 12 Salesforce dashboards and a weekly pipeline forecast in SQL and Excel used by 40 account executives.}
\resumeItem{Cut CRM data errors 30\% by setting up lead routing rules and a monthly data quality review.}
\resumeItem{Ran stakeholder management for 5 sales leaders, turning KPI definitions into Power BI reports.}
\end{itemize}
\role{Sales Operations Associate}{Jun 2022 \textendash{} Dec 2023}{Contoso Retail}{Manchester, United Kingdom}
\begin{itemize}
\resumeItem{Supported territory planning for 3 regions and kept HubSpot records clean across 2,000 accounts.}
\resumeItem{Wrote 20 process maps for quote-to-cash and trained 15 colleagues on the new workflow.}
\end{itemize}
\end{itemize}
\section{Skills}
Tools: Salesforce, HubSpot, SQL, Excel, Power BI, Tableau \\
Skills: Revenue Operations, Pipeline Management, Forecasting, Dashboards, Data Quality, Stakeholder Management, Communication
\section{Education}
\begin{itemize}[leftmargin=0in,label={}]
\role{University of Leeds}{Leeds, United Kingdom}{BSc Business Analytics}{2019 \textendash{} 2022}
\end{itemize}
\end{document}
"""
JD_GOOD = """Revenue Operations Analyst
About the role: you will own reporting and forecasting for our B2B SaaS sales team.
Requirements:
- 2+ years in RevOps or sales operations
- Strong SQL and Excel skills
- Experience with Salesforce and Power BI dashboards
- Pipeline management and forecasting
- Stakeholder management and clear communication
Nice to have:
- Tableau
- HubSpot
What we offer: hybrid working and a learning budget.
"""
JD_BAD = """Senior Platform Engineer
Requirements:
- 6+ years with Kubernetes, Terraform and AWS
- Strong Java and Go, CI/CD pipelines with Jenkins
- Experience with Kafka, PostgreSQL and microservices
Nice to have: Rust, GCP, Helm.
"""

fails = 0
def ok(cond, msg):
    global fails
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails += 1

# acronyms and long forms are the same keyword
n = ats.norm("Led RevOps and GTM work, owned KPIs and BI dashboards, ran CRM hygiene.")
ok(all(ats.found(k, n) for k in ("Revenue Operations", "Go-to-Market", "KPI", "Business Intelligence", "customer relationship management")),
   "acronyms: RevOps = Revenue Operations, GTM = Go-to-Market, KPIs = KPI, BI = Business Intelligence, CRM = customer relationship management")
ok(ats.found("data visualization", ats.norm("Data visualisation in Power BI")) and ats.found("dashboards", ats.norm("built a dashboard")),
   "spelling and plurals: visualization = visualisation, dashboards = dashboard")
ok(not ats.found("marketing technology", ats.norm("Marketing, Technology and Risk")), "a phrase does not run across a comma")
kws, req, nice = ats.jd_keywords(JD_GOOD, "Revenue Operations Analyst")
ok({"SQL", "Excel", "Salesforce"} <= req and {"Tableau", "HubSpot"} <= nice, f"required vs nice-to-have from the headings (required {sorted(req)[:8]}, nice {sorted(nice)})")

if not shutil.which("pdflatex"):
    print("SKIP pdflatex not installed"); sys.exit(1 if fails else 0)

def build(body, d, name):
    f = pathlib.Path(d) / name
    f.write_text(PRE + body)
    for _ in range(2): subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f.name], cwd=d, capture_output=True)
    return f.with_suffix(".pdf"), f

with tempfile.TemporaryDirectory() as d:
    pdf, tex = build(BODY, d, "cv.tex")
    (pathlib.Path(d) / "good.txt").write_text(JD_GOOD)
    (pathlib.Path(d) / "bad.txt").write_text(JD_BAD)
    g = ats.check(pdf, pathlib.Path(d) / "good.txt", "Revenue Operations Analyst", tex, sources=d)
    ok(all(p["ok"] for p in g["parsing"]), "fixture CV: every parsing check passes " + str([p["check"] + ": " + p["why"] for p in g["parsing"] if not p["ok"]]))
    ok(g["score"] >= 75 and g["verdict"] == "pass", f"matching job description: {g['score']} ({g['verdict']}), 75 or more")
    b = ats.check(pdf, pathlib.Path(d) / "bad.txt", "Senior Platform Engineer", tex, sources=d)
    ok(b["score"] < 60 and b["verdict"] == "fail", f"mismatched job description: {b['score']} ({b['verdict']}), under 60")
    ok(any(s["class"] == "c" and s["keyword"].lower() == "kubernetes" for s in b["sort"]), "a tool found nowhere is an ASK MUZ item, never added")
    pdf2, tex2 = build(BODY.replace("\\section{Skills}\n", ""), d, "noskills.tex")
    s2 = ats.check(pdf2, pathlib.Path(d) / "good.txt", "Revenue Operations Analyst", tex2, sources=d)
    hp = next(p for p in s2["parsing"] if p["check"].startswith("standard headings"))
    ok(not hp["ok"] and "skills" in hp["why"] and s2["verdict"] == "fail", f"CV without the Skills heading: parsing fails ({hp['why']}), result {s2['verdict']}")
    pdf3, tex3 = build(BODY.replace("{Jun 2022 \\textendash{} Dec 2023}", "{Jun 2022}"), d, "baredate.tex")
    s3 = ats.check(pdf3, pathlib.Path(d) / "good.txt", "Revenue Operations Analyst", tex3, sources=d)
    rp = next(p for p in s3["parsing"] if p["check"].startswith("every role"))
    ok(not rp["ok"] and "date range" in rp["why"] and s3["verdict"] != "pass", f"a role with a bare date: parsing fails ({rp['why']}), result {s3['verdict']}")
    # rule 2 sort: related work on the CV = reword; in the sources = add; nowhere = ask
    (pathlib.Path(d) / "private/cv/masters").mkdir(parents=True)
    (pathlib.Path(d) / "private/cv/masters/CV_Master_X.tex").write_text("Used Looker Studio for weekly reports.")
    srt = {x[0]: x[1] for x in ats.sort_missing(["account management", "Looker Studio", "Kubernetes"], "Grew 50 accounts as account manager", ats.source_text(pathlib.Path(d)))}
    ok(srt == {"account management": "a", "Looker Studio": "b", "Kubernetes": "c"}, f"missing keywords sorted reword / add / ask ({srt})")
    # 27 Nov 2026 pm2: answer bank sections 9, 12 and 12b; a "No" line is a gap (d), never a source, never asked again
    (pathlib.Path(d) / "private/Applications").mkdir(parents=True)
    (pathlib.Path(d) / "private/Applications/answer_bank.md").write_text("## 9. Tools\n- Excel\n## 12b. Decisions\n- Jira, Agile, UAT: No. Never claim them.\n- BigQuery / data warehouse querying: Yes (BigQuery).\n## 13. Other\n- Kubernetes")
    rt = pathlib.Path(d)
    srt2 = {x[0]: x[1] for x in ats.sort_missing(["Jira", "BigQuery", "Kubernetes", "outreach"], "cv", ats.source_text(rt), ats.never_claim(rt))}
    ok(srt2 == {"Jira": "d", "BigQuery": "b", "Kubernetes": "c", "outreach": "c"}, f"answer bank 12b: Yes items are sources, No items are gaps, other sections are not read ({srt2})")

print(f"\n{fails} FAILED" if fails else "\nALL PASSED")
sys.exit(1 if fails else 0)
