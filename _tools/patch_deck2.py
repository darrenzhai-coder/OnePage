# -*- coding: utf-8 -*-
import ast

# ---------- slides_v2: add bottom line to the three-shot slide ----------
p = r"_tools\slides_v2.py"
s = open(p, encoding="utf-8").read()
old = '''        shots=[("deck_timetable.png", "课表：三种录入口"),
               ("deck_ai.png", "一句话建任务，先出草稿"),
               ("deck_tasks.png", "冷启动给默认任务")],'''
new = '''        shots=[("deck_timetable.png", "课表：三种录入口"),
               ("deck_ai.png", "一句话建任务，先出草稿"),
               ("deck_tasks.png", "冷启动给默认任务")],
        bottom="三种入口，落到同一张甘特——录入成本决定用户会不会持续用。",'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------- build_deck layout tweaks ----------
p = r"_tools\build_deck.py"
d = open(p, encoding="utf-8").read()

# team: tighter cards, wider milestone chips
d = d.replace("rect(s, x, 2.32, w, 2.42, fill=CARD, line=None, radius=0.06)",
              "rect(s, x, 2.32, w, 2.02, fill=CARD, line=None, radius=0.06)")
d = d.replace("chip(s, x, 6.32, 0.5, 0.26, w_, 8.5, CARD, GRAY, True)",
              "chip(s, x, 6.3, 0.62, 0.28, w_, 8.5, CARD, GRAY, True)")
d = d.replace("tf = tb(s, x + 0.58, 6.33, 2.2, 0.26)", "tf = tb(s, x + 0.7, 6.32, 2.1, 0.26)")

# window: pull the conclusion bar up
d = d.replace("rect(s, M, 5.55, CW, 0.85, fill=CARD, line=None, radius=0.06)\n"
              "    tf = tb(s, M + 0.32, 5.73, CW - 0.6, 0.5)\n"
              "    para(tf, sl[\"bottom\"], 12.5, INK, True, first=True, line=1.15)",
              "rect(s, M, 5.15, CW, 0.9, fill=CARD, line=None, radius=0.06)\n"
              "    tf = tb(s, M + 0.32, 5.35, CW - 0.6, 0.5)\n"
              "    para(tf, sl[\"bottom\"], 12.5, INK, True, first=True, line=1.15)")

# product: keep the screenshot clear of the footer
d = d.replace('    img = os.path.join(ASSETS, "deck_gantt.png")\n    w = 7.5\n    h = w / 1.6',
              '    img = os.path.join(ASSETS, "deck_gantt.png")\n    w = 7.3\n    h = w / 1.6')

# shots: bigger images + takeaway bar
old = '''    w = 3.55
    h = w / 1.6
    for i, (fn, cap) in enumerate(sl["shots"]):
        x = M + i * (w + 0.36)
        rect(s, x - 0.04, 2.34, w + 0.08, h + 0.08, fill=None, line=LINE, radius=0.03)
        s.shapes.add_picture(os.path.join(ASSETS, fn), Inches(x), Inches(2.38), Inches(w), Inches(h))
        tf = tb(s, x, 2.38 + h + 0.14, w, 0.26)
        para(tf, cap, 9.5, INK, True, first=True, line=1.0)'''
new = '''    w = 3.86
    h = w / 1.6
    for i, (fn, cap) in enumerate(sl["shots"]):
        x = M + i * (w + 0.21)
        rect(s, x - 0.04, 2.28, w + 0.08, h + 0.08, fill=None, line=LINE, radius=0.03)
        s.shapes.add_picture(os.path.join(ASSETS, fn), Inches(x), Inches(2.32), Inches(w), Inches(h))
        tf = tb(s, x, 2.32 + h + 0.12, w, 0.26)
        para(tf, cap, 9.5, INK, True, first=True, line=1.0)
    rect(s, M, 5.86, CW, 0.72, fill=ACC_SOFT, line=None, radius=0.06)
    tf = tb(s, M + 0.32, 6.0, CW - 0.6, 0.45)
    para(tf, sl["bottom"], 12, ACC_DK, True, first=True, line=1.1)'''
assert old in d
d = d.replace(old, new)

# closing: centre the block vertically
d = d.replace('tf = tb(s, M, 2.1, 9.0, 0.3)\n    para(tf, sl["kicker"]',
              'tf = tb(s, M, 2.62, 9.0, 0.3)\n    para(tf, sl["kicker"]')
d = d.replace('tf = tb(s, M, 2.44, 10.0, 0.9)\n    para(tf, sl["title"], 40',
              'tf = tb(s, M, 2.96, 10.0, 0.9)\n    para(tf, sl["title"], 40')
d = d.replace('tf = tb(s, M, 3.5, 9.4, 0.6)', 'tf = tb(s, M, 4.02, 9.4, 0.6)')
d = d.replace('hline(s, M, 4.62, 11.6, RGBColor(0x3A, 0x40, 0x49), 1.0)',
              'hline(s, M, 5.12, 11.6, RGBColor(0x3A, 0x40, 0x49), 1.0)')
d = d.replace('tf = tb(s, M + i * 3.95, 4.86, 3.8, 0.3)',
              'tf = tb(s, M + i * 3.95, 5.34, 3.8, 0.3)')
open(p, "w", encoding="utf-8").write(d)
ast.parse(d)
print("deck layout tweaks applied")
