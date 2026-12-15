# -*- coding: utf-8 -*-
import ast
p = r"_tools\build_deck.py"
d = open(p, encoding="utf-8").read()

# drop the redundant "OnePage" label under each code
d = d.replace('''        tf = tb(s, x + 1.20, 2.92, w - 1.3, 0.28)
        para(tf, "OnePage", 7.5, MUTED, first=True, line=1.0)
''', '''        tf = tb(s, x + 1.21, 2.94, w - 1.3, 0.26)
        para(tf, "成员", 7.2, MUTED, first=True, line=1.0)
''')

# give the milestone row a little air above the source line
d = d.replace('tf = tb(s, M, 6.04, 6.4, 0.26)', 'tf = tb(s, M, 5.96, 6.4, 0.26)')
d = d.replace("chip(s, x, 6.32, 0.62, 0.28, w_, 8.5, CARD, GRAY, True)",
              "chip(s, x, 6.22, 0.62, 0.28, w_, 8.5, CARD, GRAY, True)")
d = d.replace('tf = tb(s, x + 0.70, 6.33, 2.1, 0.26)', 'tf = tb(s, x + 0.70, 6.23, 2.1, 0.26)')
open(p, "w", encoding="utf-8").write(d)
ast.parse(d)
print("team slide spacing fixed")
