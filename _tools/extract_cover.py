# -*- coding: utf-8 -*-
import sys, zipfile
from docx import Document
from docx.shared import Pt
from docx.oxml.ns import qn

p = sys.argv[1] if len(sys.argv) > 1 else r"互联网创新与创业封面及要求.docx"
d = Document(p)

print("=== BODY ELEMENTS (in order) ===")
body = d.element.body
from docx.table import Table
from docx.text.paragraph import Paragraph

def iter_block_items(parent):
    for child in parent.element.body.iterchildren():
        if child.tag == qn('w:p'):
            yield Paragraph(child, parent)
        elif child.tag == qn('w:tbl'):
            yield Table(child, parent)

for i, block in enumerate(iter_block_items(d)):
    if isinstance(block, Paragraph):
        t = block.text
        if t.strip():
            fmt = block.paragraph_format
            sizes = set()
            fonts = set()
            for r in block.runs:
                if r.font.size: sizes.add(r.font.size.pt)
                if r.font.name: fonts.add(r.font.name)
                rpr = r._element.rPr
                if rpr is not None:
                    rf = rpr.find(qn('w:rFonts'))
                    if rf is not None:
                        for attr in ('w:eastAsia','w:ascii'):
                            v = rf.get(qn(attr))
                            if v: fonts.add(attr.split(':')[1] + '=' + v)
            print(f"[P{i}] style={block.style.name} align={fmt.alignment} sizes={sizes} fonts={fonts} first_line={fmt.first_line_indent} line_spacing={fmt.line_spacing} before={fmt.space_before} after={fmt.space_after} :: {t}")
    else:
        print(f"[TABLE {i}] rows={len(block.rows)} cols={len(block.columns)}")
        for r in block.rows:
            print("   || " + " || ".join(c.text.strip().replace("\n", "/") for c in r.cells))

print("=== SECTIONS ===")
for s in d.sections:
    print("page", s.page_width.cm, s.page_height.cm, "margins", s.top_margin.cm, s.bottom_margin.cm, s.left_margin.cm, s.right_margin.cm)

z = zipfile.ZipFile(p)
print("=== MEDIA ===", [n for n in z.namelist() if 'media' in n])
print("=== STYLES default ===")
st = d.styles['Normal']
print("Normal font:", st.font.name, st.font.size)
