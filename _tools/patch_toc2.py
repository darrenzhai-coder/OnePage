# -*- coding: utf-8 -*-
import ast

p = r"_tools\qa_word.py"
q = open(p, encoding="utf-8").read()
q = q.replace('    toc.Range.Font.Size = 9.5', '    toc.Range.Font.Size = 9')
open(p, "w", encoding="utf-8").write(q)
ast.parse(q)

p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()
b = b.replace('''    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(14)
    r = p.add_run("目　　录")''',
'''    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(8)
    r = p.add_run("目　　录")''')
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)
print("toc 9pt + tighter title")
