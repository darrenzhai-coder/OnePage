# -*- coding: utf-8 -*-
import ast

# ---------------- slides.py ----------------
p = r"_tools\slides.py"
s = open(p, encoding="utf-8").read()

old = 'lead="右边这块——既看全局又懂校园——目前是空的。",'
new = 'lead="右边这块——既看全局又懂校园——此前一直空着。",'
assert old in s
s = s.replace(old, new)

old = '''        steps=[("0–20 s", "建学期与课表", "选周次、加两门课，课表直接生成固定时间块"),
               ("20–40 s", "截图摄入", "把教务通知截图粘进来，OCR 抽出「高等数学作业 · 周五」"),
               ("40–60 s", "一句话建任务", "对 AI 说「明天下午三点交高数作业」，出草稿卡，确认后才入库")],'''
new = '''        steps=[("0–20 s", "建学期与课表", "选周次、加两门课，课表直接生成固定时间块",
                "周课表按单双周显示，两门课自动变成时间块"),
               ("20–40 s", "截图摄入", "把教务通知截图粘进来，OCR 抽出「高等数学作业 · 周五」",
                "确认面板里每个字段都能改，改完才落库"),
               ("40–60 s", "一句话建任务", "对 AI 说「明天下午三点交高数作业」，出草稿卡",
                "草稿卡写清截止时间，点确认才上甘特")],'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------------- build_deck.py ----------------
p2 = r"_tools\build_deck.py"
d = open(p2, encoding="utf-8").read()

old_m = '''    # rotated y-axis label
    ylab = tb(s, 0.95, 3.5, 3.2, 0.3)
    para(ylab, "场景：通用  →  校园", 9.5, MUTED, False, PP_ALIGN.CENTER, first=True, line=1.0)
    ylab._parent.rotation = 270

'''
assert old_m in d
d = d.replace(old_m, "")

old_h = '''    tf = tb(s, x2, 2.4, 4.0, 0.3)
    para(tf, "右上角为什么空着", 12, INK, True, first=True, line=1.0)'''
new_h = '''    tf = tb(s, x2, 2.4, 4.0, 0.3)
    para(tf, "为什么这块一直没人做", 12, INK, True, first=True, line=1.0)'''
assert old_h in d
d = d.replace(old_h, new_h)

old_d = '''    for i, (t, h, d) in enumerate(sl["steps"]):
        x = M + i * (w + g)
        rect(s, x, 2.4, w, 1.78, fill=CARD, line=None, radius=0.06)
        chip(s, x + 0.26, 2.58, 1.02, 0.32, t, 9.5, WHITE, ACC)
        tf = tb(s, x + 0.26, 3.03, w - 0.5, 1.1)
        para(tf, h, 14, INK, True, first=True, line=1.15)
        para(tf, d, 10.5, GRAY, False, line=1.35, before=5)'''
new_d = '''    for i, (t, h, d, see) in enumerate(sl["steps"]):
        x = M + i * (w + g)
        rect(s, x, 2.4, w, 2.05, fill=CARD, line=None, radius=0.06)
        chip(s, x + 0.26, 2.56, 1.02, 0.32, t, 9.5, WHITE, ACC)
        tf = tb(s, x + 0.26, 3.0, w - 0.5, 0.9)
        para(tf, h, 14, INK, True, first=True, line=1.15)
        para(tf, d, 10.2, GRAY, False, line=1.35, before=5)
        tf = tb(s, x + 0.26, 3.86, w - 0.5, 0.5)
        para(tf, "→ " + see, 9.2, ACC_DK, False, first=True, line=1.25)'''
assert old_d in d
d = d.replace(old_d, new_d)

d = d.replace('    tf = tb(s, M, 4.42, 7.6, 0.6)\n    para(tf, sl["fallback"]',
              '    tf = tb(s, M, 4.72, 7.8, 0.6)\n    para(tf, sl["fallback"]')
d = d.replace('    rect(s, M, 5.32, CW, 0.95, fill=ACC_SOFT, line=None, radius=0.06)\n    tf = tb(s, M + 0.35, 5.54, CW - 0.7, 0.55)',
              '    rect(s, M, 5.6, CW, 0.95, fill=ACC_SOFT, line=None, radius=0.06)\n    tf = tb(s, M + 0.35, 5.82, CW - 0.7, 0.55)')
open(p2, "w", encoding="utf-8").write(d)
ast.parse(d)

# ---------------- build_outline.py ----------------
p3 = r"_tools\build_outline.py"
o = open(p3, encoding="utf-8").read()
old_o = '''        for t, head, d in sl["steps"]:
            lines.append(f"- {t}｜**{head}**：{d}")'''
new_o = '''        for t, head, d, see in sl["steps"]:
            lines.append(f"- {t}｜**{head}**：{d}（{see}）")'''
assert old_o in o
o = o.replace(old_o, new_o)
open(p3, "w", encoding="utf-8").write(o)
ast.parse(o)
print("round3 patches applied")
