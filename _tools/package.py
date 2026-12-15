# -*- coding: utf-8 -*-
"""Final packaging: text dump for review, PDF copies of both deliverables."""
import os, shutil
from docx import Document

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "交付物")
QA = os.path.join(ROOT, "_qa")

doc = Document(os.path.join(OUT, "00-课程报告-寸页流年OnePage.docx"))
lines = []
for p in doc.paragraphs:
    t = p.text.strip()
    if not t:
        continue
    st = p.style.name
    if st.startswith("Heading 1"):
        lines.append("\n## " + t)
    elif st.startswith("Heading 2"):
        lines.append("\n### " + t)
    else:
        lines.append(t)
for i, tb in enumerate(doc.tables):
    lines.append("\n[表格 %d]" % (i + 1))
    for r in tb.rows:
        lines.append(" | ".join(c.text.strip() for c in r.cells))
txt = os.path.join(QA, "report-text.md")
open(txt, "w", encoding="utf-8").write("\n".join(lines))
print("text dump:", txt, os.path.getsize(txt))

# PDF copies
try:
    shutil.copyfile(os.path.join(QA, "report.pdf"),
                    os.path.join(OUT, "00-课程报告-寸页流年OnePage.pdf"))
    print("copied report pdf")
except Exception as e:
    print("pdf copy failed:", e)

# deck pdf via PowerPoint
import win32com.client as win32
ppt = win32.Dispatch("PowerPoint.Application")
pres = None
try:
    pres = ppt.Presentations.Open(os.path.join(QA, "deck.pptx"), ReadOnly=True, WithWindow=False)
    pres.SaveAs(os.path.join(QA, "deck.pdf"), 32)
finally:
    if pres is not None:
        pres.Close()
    ppt.Quit()
shutil.copyfile(os.path.join(QA, "deck.pdf"),
                os.path.join(OUT, "02-商业计划PPT-寸页流年OnePage.pdf"))
print("copied deck pdf")
for f in sorted(os.listdir(OUT)):
    p = os.path.join(OUT, f)
    if os.path.isfile(p):
        print("  ", f, os.path.getsize(p))
