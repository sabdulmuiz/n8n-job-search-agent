"""Checks tailor-cv's check_cv.py symbol and text read-back (27 Nov 2026) on a made-up CV.

A CV with EUR, GBP, USD, AED and PKR figures and an accented letter, built with the template's UTF-8 lines, must come back
from the PDF exactly. The same CV with the old OT1 font and a raw euro sign must fail: it still compiles, but the euro
does not come back from the PDF, and check_cv.py exits 1. An OT1 build of an accented letter (a loose accent, as "T¨urkiye") must be caught too.
Needs pdflatex and macOS (or pdftotext / PyMuPDF). Usage: python3 test/check_cv_symbols.py
"""
import importlib.util, pathlib, shutil, subprocess, sys, tempfile

R = pathlib.Path(__file__).resolve().parent.parent
CHECK = R / ".claude/skills/tailor-cv/check_cv.py"
spec = importlib.util.spec_from_file_location("check_cv", CHECK)
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)

UTF8 = "\\pdfinterwordspaceon\n\\usepackage[T1]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\usepackage{lmodern}\n\\usepackage{textcomp}\n"
BODY = r"""\begin{document}
\begin{center}{\Huge \scshape Sam Example}\end{center}
\section{Summary}
Analyst in Türkiye and Dubai.
\section{Professional Experience}
\begin{itemize}
\resumeItem{Grew pipeline by \textbf{\texteuro{}40k} in the Netherlands, 25\% faster}
\resumeItem{Saved \pounds{}12k and \$30k a year \textendash{} with AED 110k and PKR 8.4M in new deals}
\end{itemize}
\end{document}
"""

def tex(pre_extra, body=BODY):
    return ("\\documentclass[letterpaper,11pt]{article}\n" + pre_extra
            + "\\input{glyphtounicode}\n\\pdfgentounicode=1\n\\newcommand{\\resumeItem}[1]{\\item\\small{#1}}\n" + body)

def build(src, d, name="cv.tex"):
    f = pathlib.Path(d) / name
    f.write_text(src)
    r = None
    for _ in range(2):
        r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", name], cwd=d, capture_output=True)
    pdf = f.with_suffix(".pdf")
    return pdf if r.returncode == 0 and pdf.exists() else None

fails = 0
def ok(cond, msg):
    global fails
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails += 1

if not shutil.which("pdflatex"):
    print("SKIP pdflatex not installed"); sys.exit(0)

with tempfile.TemporaryDirectory() as d:
    good = tex(UTF8)
    pdf = build(good, d)
    ok(pdf is not None, "UTF-8 CV with EUR, GBP, USD, AED, PKR and Türkiye compiles")
    text = cc.pdf_text(pdf) if pdf else None
    diff, bad = cc.symbol_check(good.split("\\begin{document}", 1)[1], text or "")
    ok(text is not None and not diff and not bad, f"UTF-8 CV: every symbol and accented letter reads back exactly (diff {diff}, bad {bad})")
    ok(text is not None and "€" in text and "£" in text and "AED" in text and "PKR" in text and "Türkiye" in text, "UTF-8 CV: €, £, AED, PKR and Türkiye are in the PDF text")

with tempfile.TemporaryDirectory() as d:
    broken = tex("", BODY.replace("\\texteuro{}", "€"))   # old template: OT1 font, no encoding lines, a raw euro sign
    f = pathlib.Path(d) / "Broken_Role_2026-11-27.tex"
    f.write_text(broken)
    r = subprocess.run([sys.executable, str(CHECK), str(f)], capture_output=True, text=True)
    sym = next((l for l in r.stdout.splitlines() if "symbols read back" in l), "")
    ok(r.returncode == 1 and "RESULT: FAIL" in r.stdout and "FAIL UTF-8" in r.stdout and sym.startswith("FAIL") and "'€', 1, 0" in sym,
       "OT1 CV with a raw €: it compiles, but check_cv.py fails the encoding lines and the € read-back, and exits 1" + ("" if sym else " " + r.stdout[-1500:]))

with tempfile.TemporaryDirectory() as d:
    ot1 = tex("", BODY.replace("Türkiye", 'T\\"urkiye').replace("\\texteuro{}", "\\$"))   # OT1 build that compiles
    pdf = build(ot1, d)
    text = cc.pdf_text(pdf) if pdf else None
    diff, bad = cc.symbol_check(BODY.split("\\begin{document}", 1)[1].replace("\\texteuro{}", "\\$"), text or "")
    ok(text is not None and (bad or diff), f"OT1 accented letter: caught as a loose accent or a missing letter (bad {bad}, diff {diff})")

# 27 Nov 2026 pm2: the "% PDF:" comment names the company ("Visa"); comment lines are not CV text, so the visa check passes
with tempfile.TemporaryDirectory() as d:
    f = pathlib.Path(d) / "Visa_Role_2026-11-27.tex"
    f.write_text(tex("") + "\n% PDF: Someone_Visa_2026.pdf\n")
    r = subprocess.run([sys.executable, str(CHECK), str(f)], capture_output=True, text=True)
    vl = next((l for l in r.stdout.splitlines() if "no visa/sponsor mention" in l), "")
    ok(vl.startswith("PASS"), "a company named Visa in the % PDF comment line: the visa check passes (" + vl.strip()[:80] + ")")

r = subprocess.run([sys.executable, str(CHECK), "/nonexistent/cv.tex"], capture_output=True, text=True)
ok(r.returncode == 1, "a missing file: check_cv.py exits 1")
print(f"\n{fails} FAILED" if fails else "\nALL PASSED")
sys.exit(1 if fails else 0)
