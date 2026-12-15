# -*- coding: utf-8 -*-
import ast
p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()
old = '''    for row in t.rows:
        rp = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        rp.append(cs)'''
new = '''    for row in t.rows:
        rp = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        rp.append(cs)
    # keep the whole table on one page unless it is very long
    if len(t.rows) <= 10:
        for row in t.rows[:-1]:
            for cell in row.cells:
                for par in cell.paragraphs:
                    par.paragraph_format.keep_with_next = True'''
assert old in b
b = b.replace(old, new)
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)
print("table keep-together applied")
