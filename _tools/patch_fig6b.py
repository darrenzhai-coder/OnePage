# -*- coding: utf-8 -*-
import ast

p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()
s = s.replace('    row1_h = 956          # crop the empty middle band of the app window',
              '    row1_h = 525          # keep only the used band of the app window')
s = s.replace('img1 = img1.resize((CW_, row1_h), Image.LANCZOS)',
              'img1 = img1.resize((CW_, row1_h), Image.LANCZOS)')
s = s.replace('img1 = Image.open(base).convert("RGB").crop((0, 0, 2560, 1020))',
              'img1 = Image.open(base).convert("RGB").crop((0, 0, 2560, 560))')
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()
b = b.replace('"fig6_prototype.png": 13.2,', '"fig6_prototype.png": 14.2,')
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)
print("fig6 cropped tighter")
