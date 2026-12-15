# -*- coding: utf-8 -*-
"""Format compliance check: headings inherit 15pt/1.5 from style; body = 12pt/20pt/2 chars."""
import os
from collections import Counter
from docx import Document
from docx.oxml.ns import qn
from docx.text.paragraph import Paragraph

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
doc = Document(os.path.join(ROOT, "交付物", "00-课程报告-寸页流年OnePage.docx"))

sec = doc.sections[0]
print("page %.2f x %.2f cm | margins T%.2f B%.2f L%.2f R%.2f" % (
    sec.page_width.cm, sec.page_height.cm, sec.top_margin.cm, sec.bottom_margin.cm,
    sec.left_margin.cm, sec.right_margin.cm))

for name in ("Heading 1", "Heading 2", "Normal"):
    st = doc.styles[name]
    print("style %-10s font=%s size=%s | line=%s" % (
        name, st.font.name, st.font.size.pt if st.font.size else None,
        st.paragraph_format.line_spacing))

kinds = Counter()
bad = []
h1 = h2 = 0
for el in doc.element.body.iterchildren():
    if el.tag != qn("w:p"):
        continue
    p = Paragraph(el, doc)
    t = p.text.strip()
    if not t:
        kinds["empty"] += 1
        continue
    style = p.style.name
    if style.startswith("Heading 1"):
        h1 += 1
        pf = p.paragraph_format
        if pf.line_spacing != 1.5:
            bad.append(("H1 spacing", t[:14], pf.line_spacing))
        continue
    if style.startswith("Heading 2"):
        h2 += 1
        pf = p.paragraph_format
        if pf.line_spacing != 1.5:
            bad.append(("H2 spacing", t[:14], pf.line_spacing))
        continue
    sizes = {r.font.size.pt for r in p.runs if r.font.size}
    if sizes == {12.0}:
        kinds["body-12"] += 1
        pf = p.paragraph_format
        ind = p._p.pPr.find(qn("w:ind")) if p._p.pPr is not None else None
        flc = ind.get(qn("w:firstLineChars")) if ind is not None else None
        ok = pf.line_spacing is not None and abs(pf.line_spacing.pt - 20) < 0.01 and flc == "200"
        if not ok:
            bad.append(("BODY", t[:14], pf.line_spacing, flc))
    elif sizes == {10.5}:
        kinds["caption/ref"] += 1
    elif sizes == {18.0}:
        kinds["report-title"] += 1
    elif sizes == {9.0}:
        kinds["author-note"] += 1
    elif sizes == {32.0}:
        kinds["cover-title"] += 1
    else:
        kinds["other %s" % sorted(sizes)] += 1

print("H1 %d | H2 %d | tables %d | images %d" % (h1, h2, len(doc.tables), len(doc.inline_shapes)))
print("paragraph kinds:", dict(kinds))
print("violations:", len(bad))
for b in bad[:8]:
    print("  ", b)
