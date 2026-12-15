# -*- coding: utf-8 -*-
import ast
p = r"_tools\build_figures.py"
f = open(p, encoding="utf-8").read()
old = '''        pos = [(4, 46), (52, 46), (4, 28), (52, 28), (4, 10), (52, 10)]
        for (lx, ly), (key, val) in zip(pos, p["rows"]):
            ax.text(lx, ly + 7.5, key, fontsize=5.6, color=GRAY, fontproperties=prop, va="center")
            ax.text(lx, ly - 3, val, fontsize=6.2, color=INK, fontproperties=prop, va="center")'''
new = '''        pos = [(4, 42), (52, 42), (4, 23), (52, 23), (4, 4), (52, 4)]
        for (lx, ly), (key, val) in zip(pos, p["rows"]):
            ax.text(lx, ly + 9, key, fontsize=5.4, color=GRAY, fontproperties=prop, va="center")
            ax.text(lx, ly + 1, val, fontsize=6.2, color=INK, fontproperties=prop, va="center")'''
assert old in f
f = f.replace(old, new)
open(p, "w", encoding="utf-8").write(f)
ast.parse(f)
print("fig2 spacing fixed")
