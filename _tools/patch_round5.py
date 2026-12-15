# -*- coding: utf-8 -*-
import ast

# ---------- fig6: crop the empty middle of the gantt screenshot ----------
p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()
s = s.replace('    row1_h = 1500', '    row1_h = 956          # crop the empty middle band of the app window')
s = s.replace('    img1 = Image.open(base).convert("RGB").resize((CW_, row1_h), Image.LANCZOS)',
              '    img1 = Image.open(base).convert("RGB").crop((0, 0, 2560, 1020))\n'
              '    img1 = img1.resize((CW_, row1_h), Image.LANCZOS)')
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------- builder: cover spacing ----------
p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()
b = b.replace('    pf.space_before = Pt(96)\n    pf.space_after = Pt(34)',
              '    pf.space_before = Pt(150)\n    pf.space_after = Pt(40)')
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)

# ---------- qa_word: tighter TOC ----------
p = r"_tools\qa_word.py"
q = open(p, encoding="utf-8").read()
q = q.replace('    toc.Range.ParagraphFormat.SpaceAfter = 2', '    toc.Range.ParagraphFormat.SpaceAfter = 0')
open(p, "w", encoding="utf-8").write(q)
ast.parse(q)
print("round5 patch applied")
