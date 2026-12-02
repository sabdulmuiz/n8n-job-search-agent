#!/usr/bin/env python3
"""ATS check for a tailored CV (27 Nov 2026). Run it after check_cv.py passes:

    python3 ats_check.py <cv.pdf> <job_description.txt> [--title "Job title"] [--company "Name"] [--tex cv.tex] [--sources DIR] [--json]

The title and company default to the "Role" and "Company" rows of answers.md next to the job description.

It acts like a typical applicant tracking system parser (Workday, Greenhouse, Lever and Taleo style): it reads the PDF's
text with the same extractor as check_cv.py, checks that the contact details, section headings, roles and education
are recognised, and scores the CV against the job description's keywords, Jobscan style:
hard skills and tools 45, job title 15, required items 15, other job-description terms 10, parsing and sections 15.
75+ = pass, 60-74 = warn, under 60 = fail. A failed parsing check caps the result at warn; a missing standard heading
or no contact details is a fail.

No checker equals every ATS: this approximates common parsers and keyword scoring. Free and local: nothing is sent anywhere.

Each missing keyword is sorted for the tailor-cv skill (rule 2 in SKILL.md):
  (a) reword: the CV already shows related work in other words
  (b) add: the master CVs, achievements.md or answer_bank.md sections 9, 12 and 12b have it
  (d) gap: answer_bank.md answered No (12b: Jira, Agile, UAT...): never claimed, never asked again
  (c) ask: not supported anywhere; never added, listed as "ASK MUZ: do you have <keyword>?"
The script only suggests the sort; the skill decides and writes real sentences (never a keyword list or hidden text).

Exit code: 0 pass, 1 warn, 2 fail (3 when the PDF text cannot be read).
"""
import importlib.util, json, pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("check_cv", HERE / "check_cv.py")
cc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cc)

# ---------------------------------------------------------------- vocabulary
# Synonym groups: the first name is how a keyword is reported; any variant found in the CV counts as a match.
SYNONYMS = [
    ["BI", "business intelligence"], ["CRM", "customer relationship management"], ["KPI", "key performance indicator", "kpis"],
    ["SQL", "structured query language"], ["RevOps", "revenue operations", "rev ops"], ["GTM", "go-to-market", "go to market"],
    ["ERP", "enterprise resource planning"], ["SaaS", "software as a service"], ["B2B", "business to business", "business-to-business"],
    ["B2C", "business to consumer"], ["AI", "artificial intelligence"], ["ML", "machine learning"], ["ETL", "extract transform load"],
    ["QBR", "quarterly business review"], ["CPQ", "configure price quote"], ["OKR", "objectives and key results"],
    ["SLA", "service level agreement"], ["UAT", "user acceptance testing"], ["BRD", "business requirements document"],
    ["ROI", "return on investment"], ["CX", "customer experience"], ["SDLC", "software development life cycle"],
    ["API", "application programming interface"], ["LLM", "large language model"], ["NLP", "natural language processing"],
    ["Excel", "microsoft excel", "ms excel"], ["Power BI", "powerbi", "pl-300"], ["Salesforce", "sfdc", "salesforce crm"],
    ["HubSpot", "hubspot crm"], ["Google Analytics", "ga4"], ["A/B testing", "ab testing", "split testing", "a b testing"],
    ["CRO", "conversion rate optimisation", "conversion rate optimization"], ["SEO", "search engine optimisation", "search engine optimization"],
    ["PPC", "pay per click", "paid search"], ["LTV", "lifetime value", "customer lifetime value", "clv"], ["CAC", "customer acquisition cost"],
    ["ARR", "annual recurring revenue"], ["MRR", "monthly recurring revenue"], ["P&L", "profit and loss", "p l"],
    ["SDR", "sales development"], ["MarTech", "marketing technology"], ["ICP", "ideal customer profile"],
    ["Microsoft 365", "office 365", "ms office", "microsoft office"], ["Power Automate", "microsoft flow"],
    ["data visualisation", "data visualization", "visualisation", "visualization"], ["modelling", "modeling"],
    ["prioritisation", "prioritization", "prioritising", "prioritizing"], ["organised", "organized"],
    ["optimisation", "optimization"], ["analyse", "analyze", "analysing", "analyzing"], ["e-commerce", "ecommerce"],
    ["dashboards", "dashboard", "dashboarding"], ["forecasting", "forecast", "forecasts"], ["reporting", "reports", "report"],
    ["stakeholder management", "managing stakeholders", "stakeholder engagement"], ["cross-functional", "cross functional"],
    ["process mapping", "process maps", "as-is and to-be", "as is to be"], ["requirements gathering", "requirements elicitation", "gathering requirements", "gathering client requirements"],
]
HARD = """sql|excel|power bi|tableau|looker|looker studio|qlik|python|r programming|vba|google sheets|google analytics|google tag manager|
salesforce|hubspot|marketo|pardot|braze|klaviyo|mailchimp|segment|snowflake|bigquery|redshift|dbt|airflow|databricks|sap|oracle|netsuite|
zapier|make.com|n8n|gong|outreach.io|salesloft|clari|zoominfo|apollo|sales navigator|notion|figma|mixpanel|amplitude|power automate|
power apps|visio|lucidchart|bpmn|uml|jira|confluence|asana|monday.com|microsoft 365|chatgpt|gemini|openai|copilot|crm|erp|cpq|api|etl|
data analysis|data analytics|business analysis|financial analysis|financial modelling|forecasting|budgeting|variance analysis|reporting|
dashboards|data visualisation|data modelling|data quality|data governance|data cleaning|data mining|statistics|statistical analysis|regression|
process mapping|process improvement|process automation|workflow automation|automation|requirements gathering|user stories|uat|brd|
gap analysis|root cause analysis|business case|kpi|okr|sla|agile|scrum|kanban|project management|change management|
pipeline management|sales operations|revenue operations|revops|sales forecasting|territory planning|quota|commission|lead scoring|
lead routing|lead generation|prospecting|account management|key account management|customer success|onboarding|renewals|churn|retention|
upsell|cross-sell|sales enablement|enablement|playbooks|deal desk|pricing|quoting|discounting|contract management|order management|
billing|invoicing|revenue recognition|deal structuring|market research|competitive analysis|segmentation|customer segmentation|
cohort analysis|funnel analysis|attribution|a/b testing|cro|seo|sem|ppc|google ads|meta ads|email marketing|marketing automation|
marketing operations|campaign management|crm administration|crm hygiene|data entry|saas|ai|machine learning|llm|prompt engineering|
gtm|go-to-market|ltv|cac|arr|mrr|p&l|bi|business intelligence|excel modelling|pivot tables|power query|dax|google workspace|martech|
product analytics|product management|roadmap|backlog|wireframes|personalisation|journey orchestration|real-time|decision logic|
workshops|process documentation|documentation|azure devops|sharepoint|power platform|hris|ats|deal review|contract review|
order forms|quote-to-cash|salesforce cpq|data warehouse|data pipeline|google looker|metabase|stripe|chargebee|zuora|
kubernetes|terraform|aws|azure|gcp|java|javascript|typescript|docker|jenkins|kafka|postgresql|mysql|mongodb|react|node.js|git|github|
ci/cd|linux|rust|helm|microservices|spark|hadoop|pandas|numpy|scikit-learn|tensorflow|pytorch|alteryx|knime|sas|spss|stata"""
SOFT = """communication|stakeholder management|collaboration|cross-functional|problem solving|attention to detail|analytical|ownership|proactive|
self-starter|organised|prioritisation|time management|presentation|storytelling|adaptability|curiosity|teamwork|leadership|negotiation|
customer-focused|detail-oriented|initiative|facilitation|accountability|relationship building|influencing|written communication|verbal communication"""
DOMAIN = """fintech|banking|financial services|asset management|investment management|mortgage|lending|regulatory|compliance|b2b|b2c|
e-commerce|retail|marketplace|fashion|logistics|supply chain|healthcare|education|higher education|insurance|payments|devops|startup|
scaleup|spend management|lottery|gaming|real estate|property|telecom|hospitality|fitness|consulting|enterprise|smb|mid-market|
subscription|recurring revenue|digital channels|customer journey|mobile app"""
CERTS = """pl-300|salesforce administrator|salesforce certified|hubspot certification|hubspot certified|google analytics certification|cbap|ecba|
ccba|iiba|bcs|pmp|prince2|scrum master|csm|psm|tableau certified|aws certified|itil|six sigma|lean six sigma|microsoft certified"""
DOMAIN_SET = {x.strip() for x in DOMAIN.replace("\n", "").split("|")}
TITLE_NOISE = {"junior", "senior", "sr", "jr", "associate", "lead", "i", "ii", "iii", "hybrid", "remote", "the", "of", "and", "a", "an",
               "in", "at", "for", "to", "with", "on", "m", "f", "d", "x"}
ACRONYM_STOP = {"UK", "EU", "US", "USA", "UAE", "KSA", "GCC", "MENA", "EMEA", "APAC", "OR", "AND", "THE", "WE", "YOU", "CV", "HR", "ID",
                "FAQ", "PS", "OTE", "VP", "CEO", "CFO", "COO", "CTO", "NYSE", "NASDAQ", "LLC", "LTD", "PLC", "BV", "GMBH", "AG", "SA",
                "INC", "TBC", "TBD", "ASAP", "ETC", "AM", "PM", "IT", "IS", "IN", "ON", "AT", "TO", "OF", "BY", "AN", "DE", "EN", "NL", "MS"}
RELATED = {   # rule 2a hints: a missing keyword whose related words are already on the CV is usually a reword
    "pipeline management": ["pipeline"], "stakeholder management": ["stakeholder", "c-suite", "decision-maker", "decision makers"],
    "forecasting": ["forecast"], "reporting": ["report", "dashboard"], "data analysis": ["analysed", "analysing", "analysis", "insight"],
    "process improvement": ["redesign", "streamline", "cut time", "process"], "automation": ["automated", "automat"],
    "workflow automation": ["automated workflow", "n8n"], "account management": ["account manager", "accounts"],
    "customer success": ["retention", "onboarding", "client relationships"], "communication": ["present", "engaged", "communicat"],
    "cross-functional": ["internal teams", "across teams", "with sales", "with marketing"], "negotiation": ["negotiat", "closed"],
    "crm": ["hubspot", "salesforce"], "lead generation": ["prospecting", "leads"], "market research": ["market data", "competitor"],
    "competitive analysis": ["competitor"], "requirements gathering": ["requirements", "client needs"], "kpi": ["metric", "conversion rate"],
    "business case": ["business case", "roi"], "presentation": ["present"], "problem solving": ["root cause", "solved", "fixed"],
    "data visualisation": ["dashboard", "power bi", "tableau"], "dashboards": ["power bi", "tableau", "reports"],
    "prospecting": ["linkedin prospecting", "outreach", "leads"], "renewals": ["retention", "repeat"], "churn": ["retention"],
    "business analysis": ["business analyst", "analysed", "process"], "analytical": ["analys", "analyz"],
    "initiative": ["independent", "built", "redesign"], "detail-oriented": ["accura", "human-reviewed", "reviewed"],
    "attention to detail": ["accura", "reviewed"], "ownership": ["owned", "independent", "end-to-end"],
    "project management": ["project", "delivered"], "change management": ["adopt", "change"],
}
STD_HEADINGS = {
    "summary": {"summary", "professional summary", "profile", "professional profile", "about me", "career summary"},
    "experience": {"professional experience", "experience", "work experience", "employment history", "career history", "relevant experience"},
    "skills": {"skills", "technical skills", "skills and tools", "core skills", "key skills", "skills & tools", "skills and certifications"},
    "education": {"education", "education and qualifications", "academic background"},
    "certifications": {"certifications", "certificates", "licences and certifications", "projects & certifications", "projects \\& certifications"},
    "projects": {"projects", "selected projects", "projects & certifications"},
}
MON = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?"
ONE_DATE = rf"(?:{MON}\s+\d{{4}}|\d{{1,2}}/\d{{4}}|\d{{4}})"
RANGE = rf"{ONE_DATE}\s*(?:–|-|—|to)\s*(?:{ONE_DATE}|Present|Current|Now|Today)"
DATE_AT_END = re.compile(rf"\s*((?:{RANGE})|{ONE_DATE})\s*$", re.I)
LOCATION_AT_END = re.compile(r"\s+((?:[A-Z][A-Za-z.'-]+(?:\s[A-Z][A-Za-z.'-]+)*,\s*[A-Z][A-Za-z.' -]+)|Remote|Hybrid)\s*$")

# ---------------------------------------------------------------- normalising and matching
def stem(w):
    if len(w) > 4 and w.endswith("ies"): return w[:-3] + "y"
    if len(w) > 5 and w.endswith("ing"): return w[:-3]
    if len(w) > 4 and w.endswith("ed") and not w.endswith("eed"): return w[:-2]
    if len(w) > 3 and w.endswith("es") and w[-3] in "sxz": return w[:-2]
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"): return w[:-1]
    return w

def norm(text):
    t = text.lower().replace("&", " and ").replace("’", "'")
    t = re.sub(r"[,;:.!?()\[\]•|]+(?=\s|$)|\n", " | ", t)          # a phrase never runs across a comma, full stop or line
    t = re.sub(r"[^a-z0-9+#/|]+", " ", t).replace("/", " ")
    return " " + " ".join(stem(w) for w in t.split()) + " "

def group_of(term):
    k = norm(term)
    for g in SYNONYMS:
        if any(norm(v) == k for v in g): return g
    return [term]

def found(term, ntext):
    return any(norm(v) in ntext for v in group_of(term))

def label(term, jd=""):
    g = group_of(term)
    if len(g) == 1 and jd:   # a vocabulary word is reported as the posting writes it (CBAP, Visio)
        m = re.search(r"(?<![A-Za-z])" + re.escape(term) + r"(?![A-Za-z])", jd, re.I)
        if m: return m.group(0)
    return g[0]

def vocab(block):
    return [x.strip() for x in block.replace("\n", "").split("|") if x.strip()]

# ---------------------------------------------------------------- job description
REQ_HEAD = re.compile(r"(skills required(?: for the role)?|requirements?|what you(?:'|’)?ll (?:need|bring)|what you bring(?: to (?:this|the) role)?|what you need|what we(?:'|’)?re looking for|you have|you bring|must[- ]haves?|"
                      r"essential|qualifications|who you are|about you|your profile|skills and experience|minimum qualifications)\b", re.I)
NICE_HEAD = re.compile(r"(nice[- ]to[- ]haves?|bonus(?: points)?|preferred(?: qualifications)?|desirable|a plus|would be great|ideally|"
                       r"advantageous|it(?:'|’)?s a plus|extra points)", re.I)
OTHER_HEAD = re.compile(r"(what we offer|benefits|perks|rewards(?: designed for you)?|about us|about the company|about the team|why join|our offer|"
                        r"what you(?:'|’)?ll get|we offer|fairness and culture|a note on experience|what you(?:'|’)?ll do|responsibilities|key responsibilities|"
                        r"the role|your role|job purpose)", re.I)
REQ_WORD = re.compile(r"\b(required|must have|must be|essential|need to have)\b", re.I)
HEAD_END = r"(?=\s*[:\n]|\s+[A-Z0-9(]|\s*$)"   # a heading is followed by a colon, a line break or a capitalised word
NICE_WORD = re.compile(r"\b(nice to have|a plus|preferred|bonus points|desirable|ideally|advantage|beneficial|familiarity)\b", re.I)
PERK_WORD = re.compile(r"\b(pension|salary|holiday|annual leave|vouchers?|bonus programme|health insurance|wellbeing|equity|share scheme|discount|gym)\b", re.I)

def segments(jd):
    """[(mode, text)] with mode 'req', 'nice' or 'other', from headings and per-sentence wording."""
    parts = re.split(r"(?<!e\.g\.)(?<!i\.e\.)(?<=[.!?;:])\s+|\n+|\s[•·▪●]\s|\s-\s(?=[A-Z])", jd)
    mode, out = "other", []
    for p in parts:
        p = p.strip()
        if not p: continue
        head = lambda rx: re.match(r"\s*(?i:" + rx.pattern + r")" + HEAD_END, p) if p[:1].isupper() else None
        if head(NICE_HEAD): mode = "nice"
        elif head(OTHER_HEAD): mode = "other"
        elif head(REQ_HEAD): mode = "req"
        m = "other" if PERK_WORD.search(p) else "nice" if NICE_WORD.search(p) else ("req" if REQ_WORD.search(p) else mode)
        out.append((m, p))
    return out

def jd_keywords(jd, title="", company=""):
    nj = norm(jd)
    kws = {}
    for cat, block in (("hard", HARD), ("soft", SOFT), ("domain", DOMAIN), ("cert", CERTS)):
        for v in vocab(block):
            if norm(v) in nj or (len(group_of(v)) > 1 and found(v, nj)):
                k = label(v, jd)
                if not any(norm(k) == norm(x) for x in kws): kws[k] = cat
    # tool-shaped words the vocabulary does not know: acronyms (CPQ, ERP) and CamelCase names (NetSuite, HubSpot)
    segs = segments(jd)
    # only from requirement or nice-to-have sentences that talk about tools or skills ("experience with X", "tools such as Y")
    ctx = re.compile(r"\b(experience|knowledge|skills?|tools?|using|use of|with|proficien|familiar|certif|qualifi|such as|e\.g\.|including)\b", re.I)
    reqtext = " ".join(t for m, t in segs if m in ("req", "nice") and ctx.search(t))
    reqtext = re.sub(r"\b[A-Z][A-Z'’]+(?:\s+[A-Z][A-Z'’&]+)+\b", " ", reqtext)   # all-caps headings ("WHAT YOU'LL BRING")
    co = {w.lower() for w in re.findall(r"[A-Za-z]+", company)}
    for tok in re.findall(r"\b([A-Z]{2,6}[0-9]?|[A-Z][a-z]+[A-Z][A-Za-z]+)\b", reqtext):
        if tok.upper() in ACRONYM_STOP or tok.lower() in co: continue
        key = label(tok)
        if not any(norm(key) == norm(k) for k in kws): kws.setdefault(key, "hard")
    # a word repeated in the company name or the posting's own brand is not a skill: drop names that only appear capitalised once at the start
    # a keyword that only ever appears inside a longer one ("BI" in "Power BI") is not counted on its own
    cnt = lambda k: max(nj.count(norm(v)) for v in group_of(k))
    for k in list(kws):
        if any(k != k2 and norm(k) in norm(k2) and cnt(k) <= cnt(k2) for k2 in kws): del kws[k]
    req, nice = set(), set()
    for mode, text in segs:
        nt = norm(text)
        for k in kws:
            if found(k, nt):
                (req if mode == "req" else nice if mode == "nice" else set()).add(k)
    nice -= req
    return kws, req, nice

def title_score(title, ncv):
    """1.0 when the posting's title (or one of its " - " parts) is on the CV as a phrase, else 0.6 x the share of its core words."""
    if not title: return 0.0, "no job title given"
    base = re.sub(r"\(.*?\)|\[.*?\]|\\\s*$", "", title).strip()
    base = re.sub(r",.*$|\s+(?:at|for|with)\s.*$", "", base).strip() or title
    parts = [base] + [x.strip() for x in re.split(r"\s[-–|/]\s", base) if x.strip() and x.strip() != base]
    best = (0.0, f'"{base}": no core words')
    for t in parts:
        if found(t, ncv): return 1.0, f'"{t}" found'
        words = [w for w in re.findall(r"[A-Za-z][A-Za-z+&-]*", t) if w.lower() not in TITLE_NOISE and w.lower() not in ("specialist", "&")]
        if not words: continue
        hit = [w for w in words if found(w, ncv)]
        sc = 0.6 * len(hit) / len(words)
        if sc >= best[0]: best = (sc, f'"{t}" not found as a phrase; words found: {", ".join(hit) or "none"}')
    return best

# ---------------------------------------------------------------- parsing
def sections(lines):
    """{name: (start, end)} line ranges for the recognised headings, and the headings in order."""
    found_h = []
    for i, l in enumerate(lines):
        k = re.sub(r"\s+", " ", l.strip().lower().rstrip(":"))
        for name, alts in STD_HEADINGS.items():
            if k in alts:
                found_h.append((i, name)); break
    rng = {}
    for j, (i, name) in enumerate(found_h):
        end = found_h[j + 1][0] if j + 1 < len(found_h) else len(lines)
        rng.setdefault(name, (i, end))
    return rng, [n for _, n in found_h]

def parse_checks(text, tex=None, pdf=None):
    lines = [l.rstrip() for l in text.splitlines() if l.strip()]
    rng, order = sections(lines)
    res = []
    # reading order: one column, headings in a sensible order, no line carrying two dates or two headings (columns merged)
    std = [n for n in order if n in ("summary", "experience", "skills", "education")]
    two = [l for l in lines if len(re.findall(RANGE, l, re.I)) > 1 or sum(1 for alts in STD_HEADINGS.values() for a in alts if re.search(rf"(^|\s){re.escape(a)}(\s|$)", l.strip().lower()) and l.strip().lower() != a) > 2]
    ok_order = std == sorted(std, key=["summary", "experience", "skills", "education"].index) and not two
    res.append(("single-column reading order", ok_order, "" if ok_order else f"headings in order {order}; merged lines: {[l[:60] for l in two[:2]]}"))
    # contact at the top
    top = " ".join(lines[:4])
    name = lines[0].strip() if lines else ""
    has = {"name": bool(re.fullmatch(r"[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){1,5}", name)),
           "email": bool(re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", top)),
           "phone": bool(re.search(r"\+?\d[\d ()-]{7,}\d", top)),
           "location": bool(re.search(r"[A-Z][a-z]+(?:\s[A-Z][a-z]+)*,\s*[A-Z][a-z]+", top))}
    res.append(("contact found at the top (name, email, phone, location)", all(has.values()), "missing: " + ", ".join(k for k, v in has.items() if not v) if not all(has.values()) else ""))
    # standard headings
    miss = [h for h in ("summary", "experience", "skills", "education") if h not in rng]
    res.append(("standard headings recognised (Summary, Experience, Skills, Education)", not miss, f"missing: {miss}" if miss else ""))
    # roles: title + date on one line, company + location on the next
    bad_roles, roles = [], []
    if "experience" in rng:
        a, b = rng["experience"]
        exp = lines[a + 1:b]
        for i, l in enumerate(exp):
            if l.lstrip().startswith(("•", "◦", "-", "–")): continue
            m = DATE_AT_END.search(l)
            if not m: continue
            title = l[:m.start()].strip()
            nxt = exp[i + 1] if i + 1 < len(exp) else ""
            lm = LOCATION_AT_END.search(nxt)
            company = nxt[:lm.start()].strip() if lm else ""
            is_range = bool(re.fullmatch(RANGE, m.group(1).strip(), re.I))
            roles.append(title)
            probs = [x for x, ok in (("job title", title), ("company", company), ("location", lm), ("date range", is_range)) if not ok]
            if probs: bad_roles.append(f"{title or l[:30]!r}: {', '.join(probs)}")
    ok_roles = bool(roles) and not bad_roles
    res.append(("every role has a title, company, location and date range", ok_roles, "no roles found" if not roles else "; ".join(bad_roles)))
    # education: institution, degree and dates
    ed_ok, ed_why = False, "no Education section"
    if "education" in rng:
        a, b = rng["education"]
        ed = " ".join(lines[a + 1:b])
        has_e = {"institution": re.search(r"\b(University|Institute|College|School|Academy|Polytechnic)\b", ed),
                 "degree": re.search(r"\b(MSc|BSc|BA|MA|MBA|BBA|MPhil|PhD|Bachelor|Master|Diploma|Degree|A-Levels?|BEng|MEng|LLB)\b", ed),
                 "dates": re.search(r"\b(19|20)\d{2}\b", ed)}
        ed_ok = all(has_e.values())
        ed_why = "" if ed_ok else "missing: " + ", ".join(k for k, v in has_e.items() if not v)
    res.append(("education has institution, degree and dates", ed_ok, ed_why))
    # text a parser would lose: headers/footers, tables, text boxes, images
    lost = []
    if tex is not None:
        body = tex.split(r"\begin{document}", 1)[-1]
        for rx, why in ((r"\\includegraphics", "image"), (r"\\begin\{(?:multicols|minipage|wrapfigure)\}", "columns or text box"),
                        (r"\\(?:fancyhead|fancyfoot|lhead|rhead|chead|lfoot|rfoot|cfoot)\{[^}]", "text in a header or footer"),
                        (r"\\begin\{(?:tikzpicture|picture)\}", "drawing"), (r"\\(?:parbox|framebox|fbox)\b", "text box"),
                        (r"\\begin\{(?:table|longtable)\}", "table"), (r"\\textcolor\{white\}|\\color\{white\}", "white text")):
            if re.search(rx, tex if "head" in why else body): lost.append(why)
        b2 = re.sub(r"(?m)^\s*%.*$", "", body)
        b2 = re.sub(r"\\(?:begin|end)\{[^}]*\}(\[[^\]]*\])?|\[[^\]]*=[^\]]*\]", " ", b2)
        words = [w for w in re.findall(r"[A-Za-z]{4,}", re.sub(r"\\[a-zA-Z]+\*?(\[[^\]]*\])?", " ", b2))]
        nt = re.sub(r"-\s*\n\s*", "", text).lower()
        gone = [w for w in words if w.lower() not in nt]
        if words and len(gone) / len(words) > 0.03: lost.append(f"{len(gone)} source words not in the PDF text ({', '.join(sorted(set(gone))[:6])})")
    if pdf is not None:
        raw = pathlib.Path(pdf).read_bytes()
        if b"/Subtype /Image" in raw or b"/Subtype/Image" in raw: lost.append("an image in the PDF")
    if re.search(r"(?mi)^\s*(page \d+( of \d+)?|\d+\s*/\s*\d+)\s*$", text): lost.append("a page number or footer line")
    res.append(("no text in headers, footers, tables, text boxes or images", not lost, "; ".join(dict.fromkeys(lost))))
    # symbols and letters extracted correctly
    bad = sorted({c for c in text if c in "¿\ufffd"} | set(cc.LOOSE_MARK.findall(text)))
    res.append(("no symbols or letters extracted wrongly", not bad, f"found {bad}" if bad else ""))
    return res, rng

# ---------------------------------------------------------------- rule 2 sort
def repo_root(start):
    for d in [start, *start.parents]:
        if (d / "private" / "cv").is_dir(): return d
    return None

def source_text(root):
    if not root: return ""
    files = list((root / "private/cv/masters").glob("CV_Master_*.tex")) + [root / "private/cv/achievements.md", root / "private/cv/profile.md"]
    t = "\n".join(f.read_text(errors="ignore") for f in files if f.exists())
    ab = root / "private/Applications/answer_bank.md"
    if ab.exists():
        # 27 Nov 2026 pm2: sections 9, 12 and 12b. A line Muiz answered "No" is not a source: its tools are gaps (never_claim)
        a = ab.read_text(errors="ignore")
        for m in re.finditer(r"(?ms)^## (?:9|12|12b)\. .*?(?=^## |\Z)", a):
            t += "\n" + "\n".join(l for l in m.group(0).splitlines() if not NO_LINE.search(l))
    return t

NO_LINE = re.compile(r":\s*(?:No\b|not confirmed\b)", re.I)
def never_claim(root):
    """Tools answer_bank.md sections 9, 12 and 12b answer "No" (e.g. "Jira, Agile, UAT: No."): never claimed, never asked again."""
    out = set()
    ab = (root / "private/Applications/answer_bank.md") if root else None
    if not ab or not ab.exists(): return out
    for m in re.finditer(r"(?ms)^## (?:9|12|12b)\. .*?(?=^## |\Z)", ab.read_text(errors="ignore")):
        for l in m.group(0).splitlines():
            if not NO_LINE.search(l): continue
            # 28 Nov 2026: one line may hold several answers ("Technology roadmap / IT strategy work: No. Budgeting (...): No. Alteryx: No.")
            l = re.sub(r"\([^)]*\)", "", re.sub(r"^\s*[-*]\s*", "", l))
            for head in re.findall(r"(?:^|[.;]\s+)([^.;:]+?):\s*(?:No|not confirmed)\b", l, re.I):   # 3 Dec 2026: "not confirmed. Never claim them" counts too
                for w in re.split(r",|/", head):
                    w = re.sub(r"\s+(?:work|experience)$", "", w.strip(" .").lower())
                    if w == "make": w = "make.com"   # 3 Dec 2026: the tool, not the word
                    if w and len(w) <= 40 and w not in ("outreach",): out.add(w)   # "Outreach" the tool; the word itself is ordinary sales work
    return out

def sort_missing(missing, cv_text, src, never=None):
    ncv, nsrc = norm(cv_text), norm(src)
    out = []
    for k in missing:
        rel = RELATED.get(k.lower(), [])
        if never and (k.lower() in never or any(n and n in k.lower().split() for n in never)):
            out.append((k, "d", f"gap: Muiz answered No (answer bank 12b); never claim, do not ask again")); continue
        if any(r in cv_text.lower() for r in rel): out.append((k, "a", "reword: related work is already on the CV (" + ", ".join(r for r in rel if r in cv_text.lower()) + ")"))
        elif src and found(k, nsrc): out.append((k, "b", "add: in your master CVs, achievements.md or answer bank 9/12/12b"))
        else: out.append((k, "c", f"ASK MUZ: do you have {k}" + (" experience?" if k.lower() in DOMAIN_SET else "?")))
    return out

# ---------------------------------------------------------------- main
def check(pdf, jd_path, title="", tex_path=None, sources=None, company=""):
    pdf, jd_path = pathlib.Path(pdf), pathlib.Path(jd_path)
    text = cc.pdf_text(pdf)
    if text is None: return {"error": "PDF text could not be read (needs pdftotext, PyMuPDF or macOS swiftc)"}
    jd = jd_path.read_text(errors="ignore")
    a = jd_path.parent / "answers.md"
    at = a.read_text(errors="ignore") if a.exists() else ""
    mc = re.search(r"(?m)^\|\s*Company\s*\|\s*(.+?)\s*\|", at)
    company = company or (mc.group(1) if mc else "")
    if not title:
        m = re.search(r"(?m)^\|\s*Role\s*\|\s*(.+?)\s*\|", at)
        title = re.sub(r"\s*\\$", "", m.group(1)).strip() if m else ""
    tex = None
    if tex_path: tex = pathlib.Path(tex_path).read_text(errors="ignore")
    else:
        for f in pdf.parent.glob("*.tex"):
            t = f.read_text(errors="ignore")
            if re.search(rf"(?m)^% PDF: {re.escape(pdf.name)}\s*$", t): tex = t; break
    parse, rng = parse_checks(text, tex, pdf)
    ncv = norm(text)
    kws, req, nice = jd_keywords(jd, title, company)
    hard = [k for k, c in kws.items() if c in ("hard", "cert")]
    other = [k for k, c in kws.items() if c in ("soft", "domain")]
    matched = sorted(k for k in kws if found(k, ncv))
    frac = lambda xs: (sum(1 for k in xs if found(k, ncv)) / len(xs)) if xs else 1.0
    wt = lambda k: 0.5 if k in nice else 1.0            # a nice-to-have counts half in the hard-skills share
    wfrac = lambda xs: (sum(wt(k) for k in xs if found(k, ncv)) / sum(wt(k) for k in xs)) if xs else 1.0
    ts, twhy = title_score(title, ncv)
    parts = {"hard skills and tools (45)": round(45 * wfrac(hard), 1), "job title (15)": round(15 * ts, 1),
             "required items (15)": round(15 * frac(sorted(req)), 1), "other terms (10)": round(10 * frac(other), 1),
             "parsing and sections (15)": round(15 * sum(1 for _, ok, _ in parse if ok) / len(parse), 1)}
    score = round(sum(parts.values()))
    verdict = "pass" if score >= 75 else "warn" if score >= 60 else "fail"
    pfail = [n for n, ok, _ in parse if not ok]
    if pfail and verdict == "pass": verdict = "warn"
    if any(n.startswith(("standard headings", "contact found")) for n in pfail): verdict = "fail"
    miss_req = sorted(k for k in req if not found(k, ncv))
    miss_nice = sorted(k for k in nice if not found(k, ncv))
    miss_other = sorted(k for k in kws if k not in req and k not in nice and not found(k, ncv))
    root = pathlib.Path(sources) if sources else repo_root(pdf.resolve().parent)
    src = source_text(root) if root else ""
    return {"pdf": str(pdf), "title": title, "score": score, "verdict": verdict, "parts": parts, "title_match": twhy,
            "parsing": [{"check": n, "ok": ok, "why": w} for n, ok, w in parse], "matched": matched,
            "missing_required": miss_req, "missing_nice": miss_nice, "missing_other": miss_other,
            "sort": [{"keyword": k, "class": c, "action": a} for k, c, a in sort_missing(miss_req + miss_nice + miss_other, text, src, never_claim(root))],
            "note": "No checker equals every ATS: this approximates common parsers and keyword scoring."}

def report(r):
    if "error" in r: return f"ERROR {r['error']}"
    out = [f"== {pathlib.Path(r['pdf']).name} vs {r['title'] or '(no title)'}"]
    for p in r["parsing"]: out.append(("PASS " if p["ok"] else "FAIL ") + p["check"] + (f"  ({p['why']})" if p["why"] else ""))
    for k, v in r["parts"].items(): out.append(f"  {k}: {v}")
    out.append(f"  title: {r['title_match']}")
    out.append("MATCHED: " + (", ".join(r["matched"]) or "none"))
    out.append("MISSING REQUIRED: " + (", ".join(r["missing_required"]) or "none"))
    out.append("MISSING NICE-TO-HAVE: " + (", ".join(r["missing_nice"]) or "none"))
    out.append("MISSING OTHER: " + (", ".join(r["missing_other"]) or "none"))
    for s in r["sort"]: out.append(f"  ({s['class']}) {s['keyword']}: {s['action']}")
    out.append(r["note"])
    out.append(f"ATS score {r['score']} ({r['verdict']}), missing: {', '.join(r['missing_required']) or 'none'}")
    return "\n".join(out)

if __name__ == "__main__":
    a = sys.argv[1:]
    opt = lambda n: a[a.index(n) + 1] if n in a else None
    flags = {"--title", "--tex", "--sources", "--company"}
    pos = [x for i, x in enumerate(a) if not x.startswith("--") and (i == 0 or a[i - 1] not in flags)]
    if len(pos) != 2:
        print(__doc__); sys.exit(3)
    r = check(pos[0], pos[1], opt("--title") or "", opt("--tex"), opt("--sources"), opt("--company") or "")
    print(json.dumps(r, ensure_ascii=False, indent=1) if "--json" in a else report(r))
    sys.exit(3 if "error" in r else {"pass": 0, "warn": 1, "fail": 2}[r["verdict"]])
