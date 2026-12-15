# -*- coding: utf-8 -*-
import ast
p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()
old = '''        apf.line_spacing = Pt(16)
        apf.line_spacing_rule = WD_LINE_SPACING.EXACTLY'''
new = '''        apf.line_spacing = Pt(16)
        apf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        apf.keep_with_next = True'''
assert old in b
b = b.replace(old, new)
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)
print("author note keeps with next")
