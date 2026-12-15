# -*- coding: utf-8 -*-
import ast
p = r"_tools\build_deck.py"
d = open(p, encoding="utf-8").read()

# pain: taller cards, keep the bar位置
d = d.replace('rect(s, x, 2.32, w, 1.72, fill=WHITE, line=LINE, radius=0.05)\n        rect(s, x, 2.32, 0.05, 1.72, fill=ACC, line=None, shape=MSO_SHAPE.RECTANGLE)',
              'rect(s, x, 2.32, w, 2.1, fill=WHITE, line=LINE, radius=0.05)\n        rect(s, x, 2.32, 0.05, 2.1, fill=ACC, line=None, shape=MSO_SHAPE.RECTANGLE)')
d = d.replace('tf = tb(s, x + 0.3, 2.84, w - 0.5, 1.0)\n        para(tf, q, 11.5, INK, first=True, line=1.5)',
              'tf = tb(s, x + 0.3, 2.8, w - 0.52, 1.5)\n        para(tf, q, 11.5, INK, first=True, line=1.55)')

# canvas: label wording
d = d.replace('para(tf, "定价（学生价）", 9.5, GRAY, True, first=True, line=1.0)',
              'para(tf, "阶段与定价", 9.5, GRAY, True, first=True, line=1.0)')
open(p, "w", encoding="utf-8").write(d)
ast.parse(d)
print("pain/canvas tweaks")
