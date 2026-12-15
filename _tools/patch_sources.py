# -*- coding: utf-8 -*-
import ast

# ---------------- build_deck.py ----------------
p = r"_tools\build_deck.py"
d = open(p, encoding="utf-8").read()

# 1) source line renderer
d = d.replace('''def chip(s, x, y, w, h, text, size=10, fill=CARD, color=INK, bold=False):''',
'''def srcline(s, text):
    if not text:
        return
    tf = tb(s, M, 6.66, CW - 0.2, 0.24)
    para(tf, text, 7.5, MUTED, first=True, line=1.0)


def chip(s, x, y, w, h, text, size=10, fill=CARD, color=INK, bold=False):''')

# 2) render source on every slide
d = d.replace('''        if sl["kind"] != "closing":
            foot(slide, sl["no"], total)''',
'''        if sl["kind"] != "closing":
            foot(slide, sl["no"], total)
            srcline(slide, sl.get("source"))''')

# 3) pain: chips optional
d = d.replace('''    for i, (big, lab) in enumerate(sl["chips"]):''',
'''    for i, (big, lab) in enumerate(sl.get("chips") or []):''')

# 4) funnel: shrink long values
d = d.replace('        para(tf, val, 17, colr, True, first=True, line=1.0)',
              '        para(tf, val, 17 if len(val) <= 8 else 12.5, colr, True, first=True, line=1.0)')

# 5) canvas: pricing label above price (labels are long now)
old = '''    for i, (a, b_, c) in enumerate(sl["pricing"]):
        x = M + i * (w + 0.33)
        rect(s, x, 4.2, w, 1.0, fill=WHITE, line=LINE, radius=0.06)
        tf = tb(s, x + 0.22, 4.32, 1.0, 0.26)
        para(tf, a, 9.5, GRAY, True, first=True, line=1.0)
        tf = tb(s, x + 1.06, 4.3, 1.9, 0.28)
        para(tf, b_, 11.5, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 4.68, w - 0.4, 0.3)
        para(tf, c, 8, GRAY, first=True, line=1.0)'''
new = '''    for i, (a, b_, c) in enumerate(sl["pricing"]):
        x = M + i * (w + 0.33)
        rect(s, x, 4.16, w, 1.12, fill=WHITE, line=LINE, radius=0.06)
        tf = tb(s, x + 0.22, 4.28, w - 0.4, 0.24)
        para(tf, a, 9, GRAY, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 4.56, w - 0.4, 0.3)
        para(tf, b_, 13, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 4.94, w - 0.4, 0.26)
        para(tf, c, 8, GRAY, first=True, line=1.0)'''
assert old in d
d = d.replace(old, new)
open(p, "w", encoding="utf-8").write(d)
ast.parse(d)

# ---------------- build_outline.py: 出处 ----------------
p = r"_tools\build_outline.py"
o = open(p, encoding="utf-8").read()
old = '''        n = len(s["talk"])
        L.append(f"**口播（{mmss(s['duration'])} 秒 / {n} 字，约 {round(n / (mmss(s['duration']) / 60))} 字每分）**：{s['talk']}\\n")'''
new = '''        if s.get("source"):
            L.append(f"**数据出处**：{s['source']}\\n")
        n = len(s["talk"])
        L.append(f"**口播（{mmss(s['duration'])} 秒 / {n} 字，约 {round(n / (mmss(s['duration']) / 60))} 字每分）**：{s['talk']}\\n")'''
assert old in o
o = o.replace(old, new)
o = o.replace('''    L.append("> 一致性要求：凡是讲「做完了」的地方，都能对应到一条可复跑的验证记录；凡是没做完的，都在已知问题 16 条里写明。\\n")''',
'''    L.append("> 一致性要求：凡是讲「做完了」的地方，都能对应到一条可复跑的验证记录；凡是没做完的，都在已知问题 16 条里写明。")
    L.append("> 引用规则：每页的「数据出处」与课程报告文末参考文献［1］—［8］一一对应；假设性数字必须标「假设」。\\n")''')
open(p, "w", encoding="utf-8").write(o)
ast.parse(o)
print("deck + outline patched for sources")
