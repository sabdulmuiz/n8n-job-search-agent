"""Check a CV .tex file against the CV cheat-sheet rules."""
import re, sys, subprocess, pathlib, collections, tempfile, shutil, datetime, struct

SYN = [{"achieved","delivered"},{"drove","drive"},{"grew","expanded","increased"},
       {"secured","won"},{"built","designed","developed","created"},
       {"cut","reduced"},{"produced","generated"},{"engaged","partnered"},
       {"matched","identified","sourced"}]

def group(v):
    for i,s in enumerate(SYN):
        if v in s: return f"syn{i}:{'/'.join(sorted(s))}"
    return v

def pdf_name(p):
    """<prefix>_<Company>_<year>.pdf, with _2, _3 ... if that name is taken by another CV. The prefix is the "PDF name"
    line in the private profile (profile.md, in a folder above the .tex), else the name in the CV header. The name is
    written into the .tex as a "% PDF:" line, so a rebuild replaces the same PDF."""
    p = p.resolve()
    t = p.read_text()
    m = re.search(r"^% PDF: (\S+\.pdf)\s*$", t, re.M)
    if m:
        return m.group(1)
    prefix = ""
    for d in [p.parent, *p.parents][:4]:
        f = d/"profile.md"
        if f.exists():
            m = re.search(r"^- PDF name: ([A-Za-z_-]+)", f.read_text(), re.M)
            if m: prefix = m.group(1)
            break
    if not prefix:
        m = re.search(r"\\Huge \\scshape ([^}]+)\}", t)
        prefix = "_".join(m.group(1).split()) if m else "CV"
    company = p.stem.split("_")[0]
    y = re.search(r"(\d{4})-\d\d-\d\d$", p.stem)
    base = f"{prefix}_{company}_{y.group(1) if y else datetime.date.today().year}"
    name, n = base + ".pdf", 2
    while (p.parent/name).exists():
        name, n = f"{base}_{n}.pdf", n + 1
    p.write_text(t.rstrip("\n") + f"\n% PDF: {name}\n")
    return name

FILL_MIN = 90.0   # page fill floor (%): the last line of text must end at least this far down the page
GAP_MAX = 1.1     # largest allowed distance between consecutive bullet lines, in line heights (1.0 = no gap)

# Marks each bullet's first and last baseline (\pdfsavepos) in a separate measuring build; the PDF itself is built
# from the unmodified file.
MARKS = r"""
\makeatletter
\newwrite\cvpos\immediate\openout\cvpos=\jobname.pos
\def\cvmark#1{\pdfsavepos\write\cvpos{#1 \the\pdflastypos}}
\let\cvOldItem\resumeItem
\renewcommand{\resumeItem}[1]{\cvOldItem{\leavevmode\immediate\write\cvpos{b \the\baselineskip}\cvmark{s}#1\cvmark{e}}}
\let\cvOldLS\resumeItemListStart
\renewcommand{\resumeItemListStart}{\cvOldLS\write\cvpos{L 0}}
\makeatother
"""

def fill_of(pdf):
    """Share of the page height (%) down to the lowest ink on page 1, from a 72 dpi render by macOS sips."""
    if not shutil.which("sips"):
        return None
    with tempfile.TemporaryDirectory() as d:
        bmp = pathlib.Path(d)/"p.bmp"
        subprocess.run(["sips","-s","format","bmp",str(pdf),"--out",str(bmp)],capture_output=True)
        if not bmp.exists():
            return None
        b = bmp.read_bytes()
    off = struct.unpack_from("<I", b, 10)[0]
    w, h = struct.unpack_from("<ii", b, 18)
    bpp = struct.unpack_from("<H", b, 28)[0] // 8
    row, top_down, h = (w*bpp + 3) & ~3, h < 0, abs(h)
    last = -1
    for y in range(h):
        px = b[off + y*row: off + y*row + w*bpp]
        if any((bpp < 4 or px[i+3] > 100) and min(px[i], px[i+1], px[i+2]) < 140 for i in range(0, len(px), bpp)):
            last = max(last, y if top_down else h-1-y)
    return 100.0*(last+1)/h if last >= 0 else 0.0

SWIFT_TEXT = """import Foundation
import PDFKit
guard let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1])) else { exit(1) }
print(doc.string ?? "")
"""

def pdf_text(pdf):
    """The PDF's text as an ATS would read it: pdftotext if installed, else PyMuPDF, else macOS PDFKit (a small Swift
    tool compiled once into ~/Library/Caches/tailor-cv). None when no extractor is available."""
    if shutil.which("pdftotext"):
        r = subprocess.run(["pdftotext", "-enc", "UTF-8", str(pdf), "-"], capture_output=True)
        if r.returncode == 0: return r.stdout.decode("utf-8", "replace")
    try:
        import fitz
        return "".join(page.get_text() for page in fitz.open(str(pdf)))
    except Exception:
        pass
    if shutil.which("swiftc"):
        cache = pathlib.Path.home()/"Library"/"Caches"/"tailor-cv"
        tool = cache/"pdftext"
        if not tool.exists():
            cache.mkdir(parents=True, exist_ok=True)
            (cache/"pdftext.swift").write_text(SWIFT_TEXT)
            subprocess.run(["swiftc", "-O", str(cache/"pdftext.swift"), "-o", str(tool)], capture_output=True)
        if tool.exists():
            r = subprocess.run([str(tool), str(pdf)], capture_output=True)
            if r.returncode == 0: return r.stdout.decode("utf-8", "replace")
    return None

# 27 Nov 2026 (Muiz 23 Nov: the euro sign read as "¿"): each symbol written in the source must come out of the PDF's text as itself
SYMBOLS = [("€", r"\\texteuro(?![A-Za-z])|\\euro(?![A-Za-z])|€"), ("£", r"\\pounds(?![A-Za-z])|\\textsterling(?![A-Za-z])|£"), ("$", r"\\\$"),
           ("%", r"\\%"), ("–", r"\\textendash(?![A-Za-z])|–"), ("•", r"\\resumeItem\{"),
           ("AED", r"AED"), ("PKR", r"PKR"), ("SAR", r"SAR"), ("QAR", r"QAR"), ("OMR", r"OMR")]
ACCENTED = re.compile(r"[À-ÖØ-öø-ſ]")         # accented Latin letters written as themselves (ü, é, ç ...)
LOOSE_MARK = re.compile(r"[¨´`ˆ˜˚¸˘ˇ˙˝]\s?[A-Za-z]")   # a detached accent before a letter: what an OT1 font gives ("T¨urkiye")

def symbol_check(body, text):
    """[(symbol, written, extracted)] for every symbol whose counts differ, plus the bad characters found."""
    src = body.split("\n% PDF:")[0]
    src = "\n".join(l for l in src.splitlines() if not l.lstrip().startswith("%"))
    src = src.replace(r"\newcommand{\resumeItem}", "")
    diff = []
    for sym, rx in SYMBOLS:
        n = len(re.findall(rx, src))
        got = text.count(sym)
        if n != got: diff.append((sym, n, got))
    # 27 Nov 2026 pm: every accented letter must come back as the same letter (not "u" plus a loose accent)
    for c in sorted(set(ACCENTED.findall(src))):
        n, got = src.count(c), text.count(c)
        if n != got: diff.append((c, n, got))
    bad = sorted({c for c in text if c in "¿\ufffd"} | set(LOOSE_MARK.findall(text)))
    return diff, bad

def bullet_gaps(p, d):
    """(distances between consecutive bullets in line heights, bullets whose own lines are unevenly spaced)."""
    f = pathlib.Path(d)/"cvmeasure.tex"
    f.write_text(p.read_text().replace(r"\begin{document}", r"\begin{document}" + MARKS, 1))
    subprocess.run(["pdflatex","-interaction=nonstopmode","-halt-on-error",f.name],cwd=d,capture_output=True)
    pos = pathlib.Path(d)/"cvmeasure.pos"
    if not pos.exists():
        return None
    bls, lists = None, []
    for line in pos.read_text().splitlines():
        k, _, v = line.partition(" ")
        if k == "b" and bls is None: bls = float(v.replace("pt","")) * 65536
        elif k == "L": lists.append([])
        elif k in ("s","e") and lists: lists[-1].append(int(v))
    if not bls:
        return None
    gaps, uneven = [], []
    for L in lists:
        items = list(zip(L[0::2], L[1::2]))
        for s, e in items:
            n = (s-e)/bls
            if abs(n - round(n)) > 0.15: uneven.append(round(n, 2))
        gaps += [round((e1-s2)/bls, 2) for (s1, e1), (s2, e2) in zip(items, items[1:])]
    return gaps, uneven


def pre_of(t):
    return t.split(r"\begin{document}")[0]

def check(path):
    p = pathlib.Path(path); t = p.read_text()
    out = []
    body = t.split(r"\begin{document}",1)[1]
    out.append(("no | anywhere", "|" not in t))
    out.append(("no -- anywhere", "--" not in t))
    pre = t.split(r"\begin{document}")[0]
    out.append(("no \\raggedright in preamble (outside titleformat)",
                "\\raggedright" not in pre.replace("\\scshape\\raggedright\\large","")))
    out.append(("pdfgentounicode + glyphtounicode", "\\pdfgentounicode=1" in t and "\\input{glyphtounicode}" in t))
    enc = [x for x in (r"\pdfinterwordspaceon", r"\usepackage[T1]{fontenc}", r"\usepackage[utf8]{inputenc}", r"\usepackage{lmodern}", r"\usepackage{textcomp}") if x not in pre_of(t)]
    out.append((f"UTF-8 and T1 fonts (missing: {enc})" if enc else "UTF-8, T1 fonts and real spaces (pdfinterwordspaceon, fontenc T1, inputenc utf8, lmodern, textcomp)", not enc))
    out.append(("no LinkedIn in header", "linkedin" not in body.split(r"\end{center}")[0].lower()))
    out.append(("email not hyperlinked", "\\href{mailto" not in t))
    order = [m for m in re.findall(r"\\section\{([^}]*)\}", body)]
    base = ["Summary","Professional Experience","Skills","Education"]
    extra = [x for x in order if x not in base]
    ok_order = [x for x in order if x in base] == base and order[-1] == "Education" and \
        all(re.fullmatch(r"Projects|Certifications|Projects \\& Certifications", x) for x in extra) and len(extra) <= 1
    out.append((f"section order {order}", ok_order))
    size = re.search(r"\\documentclass\[[^\]]*?(\d+)pt", pre)
    out.append((f"font size 11pt or 12pt ({size.group(1) if size else '?'}pt)", bool(size) and size.group(1) in ("11","12")))
    ls = re.search(r"\\newcommand\{\\resumeItemListStart\}\{([^\n]*)\}", pre)
    ri = re.search(r"\\newcommand\{\\resumeItem\}\[1\]\{(.*?)\n\\newcommand", pre + "\n\\newcommand", re.S)
    tight = bool(ls) and "itemsep=0pt" in ls.group(1) and "parsep=0pt" in ls.group(1) and bool(ri) and "vspace" not in ri.group(1)
    out.append(("bullet list spacing: itemsep=0pt, parsep=0pt, no \\vspace in \\resumeItem", tight))
    blank = [m.group(0)[:30] for m in re.finditer(r"\\resumeItemListStart(.*?)\\resumeItemListEnd", body, re.S) if re.search(r"\n[ \t]*\n", m.group(1))]
    out.append(("no blank lines inside bullet lists", not blank))
    # 21 Nov 2026: every role and project date is a range ("Oct 2026 \textendash{} Present", never a bare "Oct 2026")
    dates = re.findall(r"\\resume(?:Subheading|ProjectHeading)\s*\{[^{}]*\}\s*\{([^{}]*)\}", body)
    bare = [x for x in dates if re.search(r"\d{4}", x) and not re.search(r"textendash|–|Present", x)]
    out.append((f"dates are ranges (bare: {bare})" if bare else "dates are ranges (Mon YYYY \u2013 Mon YYYY or \u2013 Present)", not bare))
    exp = body.split(r"\section{Professional Experience}")[1].split(r"\section{")[0]
    roles = exp.split(r"\resumeSubheading")[1:]
    per = [len(re.findall(r"\\resumeItem\{", r)) for r in roles]
    bullets = re.findall(r"\\resumeItem\{(.*)\}\s*$", exp, re.M)
    out.append((f"10-16 bullets total ({len(bullets)})", 10 <= len(bullets) <= 16))
    out.append((f"2-4 bullets for the two latest roles, 2-3 for older ones {per}",
                all(2 <= n <= (4 if i < 2 else 3) for i, n in enumerate(per))))
    plain = lambda b: re.sub(r"\\textbf\{([^}]*)\}", r"\1", b).replace("\\textendash{}","-").replace("\\","")
    bad_num = [b[:40] for b in bullets if not re.search(r"\d", b)]
    out.append(("every bullet has a number", not bad_num))
    starts = [b[:30] for b in bullets if re.match(r"[\d\\$]", plain(b))]
    out.append(("no bullet starts with a number", not starts))
    late = []
    for b in bullets:
        w = plain(b).split()
        if not any(re.search(r"\d", x) for x in w[:6]): late.append(" ".join(w[:6]))
    out.append((f"metric in first 6 words (late: {late})", not late))
    verbs = collections.Counter(group(plain(b).split()[0].lower()) for b in bullets)
    rep = {k:v for k,v in verbs.items() if v > 2}
    out.append((f"no verb/synonym >2 {rep}", not rep))
    bolded = [b for b in bullets if "\\textbf" in b]
    pct = 100*len(bolded)/len(bullets)
    out.append((f"bold in 30-40% of bullets ({pct:.0f}%)", 25 <= pct <= 42))
    long_bold = [x for x in re.findall(r"\\textbf\{([^}]*)\}", exp) if len(x.split()) > 3]
    out.append(("bold 1-3 words", not long_bold))
    multi = [b[:30] for b in bullets if b.count("\\textbf") > 1]
    out.append(("max 1 bold per bullet", not multi))
    # 27 Nov 2026 pm2: comment lines (the "% PDF:" link, which names the company) are not CV text: "Visa" the company is fine there
    visible = "\n".join(l for l in body.splitlines() if not l.lstrip().startswith("%"))
    out.append(("no visa/sponsor mention", not re.search(r"visa|sponsor", visible, re.I)))
    # 3 Dec 2026 (answer bank 12b): the cloud certification is dropped. No CV mentions any cloud certificate (no provider, no
    # "cloud fundamentals", no line in a Certifications section). Clay, Apollo, Zapier and SAS are allowed where true.
    out.append(("no cloud certification mentioned (answer bank 12b, 3 Dec)", not re.search(r"(?:aws|amazon web services|azure|google cloud|gcp|oracle cloud|ibm cloud|cloud)[^\n]{0,40}(?:certif|fundamentals|practitioner|digital leader|az-900)|(?:az-900|cloud practitioner|cloud digital leader)|certif\w*[^\n]{0,40}\bcloud\b", visible, re.I)))
    # 3 Dec 2026 (Part 5, Muiz's wording): a UK CV's summary has exactly "Have the right to work in the UK."; any other market's
    # CV never has it. The market comes from a "% Market: <market>" line in the .tex (the skill writes it) or --market.
    RTW = "Have the right to work in the UK."
    mk = MARKET or (re.search(r"^%\s*Market:\s*(.+?)\s*$", t, re.M | re.I).group(1) if re.search(r"^%\s*Market:\s*(.+?)\s*$", t, re.M | re.I) else "")
    summ = body.split(r"\section{Summary}")[1].split(r"\section{")[0] if r"\section{Summary}" in body else ""
    summ_vis = " ".join(l for l in summ.splitlines() if not l.lstrip().startswith("%"))
    rest_vis = "\n".join(l for l in (body.replace(summ, "") if summ else body).splitlines() if not l.lstrip().startswith("%"))
    uk = mk.strip().lower() in ("uk", "united kingdom", "gb", "great britain", "england")
    if not mk:
        out.append(("market not stated (add a '% Market: <market>' line): UK right-to-work line not checked", RTW not in rest_vis))
    elif uk:
        out.append((f'UK CV: summary has exactly "{RTW}" (and nowhere else)', RTW in summ_vis and RTW not in rest_vis))
    else:
        out.append((f'{mk} CV: no UK right-to-work line', RTW not in visible))
    # money (18 Nov 2026): a figure in another currency must be one of the fixed figures in profile.md's currency rules
    fixed = ""
    for d in [p.resolve().parent, *p.resolve().parents][:4]:
        f = d/"profile.md"
        if f.exists():
            m = re.search(r"## Currency rules(.*?)(?:\n## |\Z)", f.read_text(), re.S)
            fixed = m.group(1) if m else ""
            break
    norm = lambda x: re.sub(r"\s+", " ", x.replace("\\pounds{}", "£").replace("\\euro{}", "€").replace("\\texteuro{}", "€").replace("\\textsterling{}", "£")).strip()
    money = [norm(x) for x in re.findall(r"(?:AED|QAR|SAR|OMR|PKR|GBP|EUR)\s?\d[\d.,]*\s?[kKM]?|(?:£|€|\\pounds\{\}|\\euro\{\}|\\texteuro\{\}|\\textsterling\{\})\s?\d[\d.,]*\s?[kKM]?", body)]
    odd = sorted({x for x in money if x not in norm(fixed)})
    out.append((f"money only USD or a fixed figure from profile.md ({odd})" if odd else "money only USD or a fixed figure from profile.md", not odd))
    # build in a temporary folder, so only the .tex and the PDF are left next to it
    with tempfile.TemporaryDirectory() as d:
        shutil.copy(p, d)
        subprocess.run(["pdflatex","-interaction=nonstopmode","-halt-on-error",p.name],cwd=d,capture_output=True,text=True)
        r = subprocess.run(["pdflatex","-interaction=nonstopmode","-halt-on-error",p.name],cwd=d,capture_output=True,text=True)
        log = (pathlib.Path(d)/(p.stem+".log")).read_text(errors="ignore")
        built = pathlib.Path(d)/(p.stem+".pdf")
        pdf, fill, gaps, text = None, None, None, None
        if r.returncode == 0 and built.exists():
            fill = fill_of(built)
            text = pdf_text(built)
            gaps = bullet_gaps(p, d)
            pdf = p.parent/pdf_name(p)
            shutil.copy(built, pdf)
    pages = re.search(r"Output written on .*?\((\d+) page", log.replace("\n", ""))   # 28 Nov 2026: TeX wraps a long file name over two log lines
    out.append((f"compiles, pages={pages.group(1) if pages else '?'}", r.returncode==0 and pages and pages.group(1)=="1"))
    warns = [l for l in log.splitlines() if "Warning" in l and "Font shape" not in l and "font shapes were not available" not in l and "rerunfilecheck" not in l]
    out.append((f"LaTeX warnings: {len(warns)}", not warns))
    over = log.count("Overfull")
    out.append((f"overfull boxes: {over}", over == 0))
    out.append((f"page fill {fill:.1f}% (at least {FILL_MIN:.0f}%)" if fill is not None else "page fill not measured (needs macOS sips)",
                fill is not None and fill >= FILL_MIN))
    if text is None:
        out.append(("PDF text not extracted (needs pdftotext, PyMuPDF or macOS swiftc)", False))
    else:
        diff, bad = symbol_check(body, text)
        out.append((f"symbols read back from the PDF exactly (written/read: {diff})" if diff else "symbols read back from the PDF exactly (€ £ $ % – •, AED/PKR/SAR/QAR/OMR, accented letters)", not diff))
        out.append((f"no unreadable characters in the PDF text {bad}" if bad else "no unreadable characters in the PDF text (¿, � or a loose accent)", not bad))
    if gaps is None:
        out.append(("bullet spacing not measured", False))
    else:
        g, uneven = gaps
        out.append((f"bullet line spacing: largest gap {max(g, default=1.0):.2f} line heights (at most {GAP_MAX})",
                    max(g, default=1.0) <= GAP_MAX and not uneven))
        if uneven: out.append((f"bullets with uneven inner lines {uneven}", False))
    print(f"== {p.name}" + (f" -> {pdf.name}" if pdf else " (no PDF)"))
    for name, ok in out: print(("PASS " if ok else "FAIL ") + name)
    if warns: print("   ", warns[:5])
    print(f"FILL {fill:.1f}%" if fill is not None else "FILL ?")
    nfail = sum(1 for _, ok in out if not ok)
    print(f"RESULT: {'FAIL (' + str(nfail) + ')' if nfail else 'PASS'}")
    return nfail

# 27 Nov 2026 pm: the exit code is 1 when any check failed (or a file is missing), so a pack step can never miss a FAIL
MARKET = ""
if __name__ == "__main__":
    total = 0
    args = sys.argv[1:]
    if "--market" in args:
        i = args.index("--market"); MARKET = args[i+1] if i + 1 < len(args) else ""; args = args[:i] + args[i+2:]
    sys.argv = [sys.argv[0]] + args
    for f in sys.argv[1:]:
        if not pathlib.Path(f).exists():
            print(f"== {f}\nFAIL file not found\nRESULT: FAIL (1)"); total += 1; continue
        total += check(f)
    sys.exit(1 if total or not sys.argv[1:] else 0)
