# -*- coding: utf-8 -*-
import ast

# ---------- figures: fig5 tighten ----------
p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()
s = s.replace('    fig = plt.figure(figsize=(W, 2.75))\n    ax = fig.add_axes([0, 0, 1, 1])\n'
              '    ax.set_xlim(0, 100); ax.set_ylim(9, 94); ax.axis("off")',
              '    fig = plt.figure(figsize=(W, 2.6))\n    ax = fig.add_axes([0, 0, 1, 1])\n'
              '    ax.set_xlim(0, 100); ax.set_ylim(23, 94); ax.axis("off")')
s = s.replace('    ax.text(50, 18, "闭环：录入成本越低、看起来越省事',
              '    ax.text(50, 28, "闭环：录入成本越低、看起来越省事')
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------- content: shorter title / cover value ----------
p = r"_tools\content1.py"
c = open(p, encoding="utf-8").read()
c = c.replace('title="寸页流年 · OnePage：面向大学生的桌面任务工作台"',
              'title="寸页流年 · OnePage：大学生桌面任务工作台"')
c = c.replace('work="大学生任务工作台（OnePage）——互联网创新与创业课程项目"',
              'work="大学生任务工作台（OnePage）"')
open(p, "w", encoding="utf-8").write(c)
ast.parse(c)

# ---------- builder: cover spacing, no number on page 1, keep table rows ----------
p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()

b = b.replace('    pf.space_before = Pt(60)\n    pf.space_after = Pt(30)',
              '    pf.space_before = Pt(96)\n    pf.space_after = Pt(34)')
b = b.replace('        h.set(qn("w:val"), "620")', '        h.set(qn("w:val"), "700")')

# keep table rows from splitting across pages
b = b.replace('''    # repeat header row
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    trPr.append(th)''',
'''    # repeat header row + keep rows intact
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    trPr.append(th)
    for row in t.rows:
        rp = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        rp.append(cs)''')

# first page without page number
b = b.replace('    sec.footer_distance = Cm(1.75)\n    add_page_number_footer(sec)',
              '    sec.footer_distance = Cm(1.75)\n    sec.different_first_page_header_footer = True\n    add_page_number_footer(sec)')
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)
print("report fixes applied")
