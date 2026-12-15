# -*- coding: utf-8 -*-
import ast
p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()
s = s.replace("row1_h = 760", "row1_h = 675")
s = s.replace("crop((0, 0, 2560, 811))", "crop((0, 0, 2560, 720))")
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("gantt crop -> 720")
