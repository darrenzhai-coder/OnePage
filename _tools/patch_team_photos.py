# -*- coding: utf-8 -*-
import ast

# ---------- slides_v2: members with English role ----------
p = r"_tools\slides_v2.py"
s = open(p, encoding="utf-8").read()
old = '''        members=[
            ("hhy", "组长 · 数据与甘特", "数据库与迁移、甘特主页、任务 CRUD、整合与统稿"),
            ("jcy", "录入与课表", "托盘热键、OCR 摄入与确认面板、学期与周课表"),
            ("zfk", "外壳 · 系统 · AI", "路由与模块注册、托盘/通知、Rust 壳、AI 适配"),
            ("szh", "统计 · 测试 · 打包", "完成率与时长统计、冒烟脚本、NSIS 打包、验收"),
        ],'''
new = '''        members=[
            ("hhy", "组长 · 数据与甘特", "Lead · Data & Gantt", "数据库与迁移、甘特主页、任务 CRUD、整合与统稿"),
            ("jcy", "录入与课表", "Capture & Timetable", "托盘热键、OCR 摄入与确认面板、学期与周课表"),
            ("zfk", "外壳 · 系统 · AI", "Shell · System · AI", "路由与模块注册、托盘/通知、Rust 壳、AI 适配"),
            ("szh", "统计 · 测试 · 打包", "Stats · QA · Packaging", "完成率与时长统计、冒烟脚本、NSIS 打包、验收"),
        ],
        avatar_dir="交付物/deck_assets",'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------- build_deck: team slide with photo avatars ----------
p = r"_tools\build_deck.py"
d = open(p, encoding="utf-8").read()

start = d.index("def s_team(prs, sl, total):")
end = d.index("def s_agenda(prs, sl, total):")
new_team = '''def s_team(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w, gap = 2.78, 0.17
    for i, (code, role_cn, role_en, desc) in enumerate(sl["members"]):
        x = M + i * (w + gap)
        rect(s, x, 2.30, w, 2.52, fill=CARD, line=None, radius=0.06)
        pic = os.path.join(ASSETS, "avatar_%s.png" % code)
        if not os.path.exists(pic):
            pic = os.path.join(ASSETS, "avatar_jcy.png")
        s.shapes.add_picture(pic, Inches(x + 0.20), Inches(2.46), Inches(0.92), Inches(0.92))
        tf = tb(s, x + 1.20, 2.56, w - 1.3, 0.32)
        para(tf, code, 14, INK, True, first=True, line=1.0)
        tf = tb(s, x + 1.20, 2.92, w - 1.3, 0.28)
        para(tf, "OnePage", 7.5, MUTED, first=True, line=1.0)
        tf = tb(s, x + 0.20, 3.52, w - 0.38, 0.28)
        para(tf, role_cn, 10, ACC, True, first=True, line=1.05)
        tf = tb(s, x + 0.20, 3.78, w - 0.38, 0.24)
        para(tf, role_en, 7.2, MUTED, first=True, line=1.0)
        tf = tb(s, x + 0.20, 4.06, w - 0.38, 0.72)
        para(tf, desc, 8.6, GRAY, first=True, line=1.3)

    y = 5.06
    tf = tb(s, M, y, 2.2, 0.26)
    para(tf, "协作机制", 10, MUTED, True, first=True, line=1.0)
    for i, t in enumerate(sl["tri"]):
        chip(s, M + i * 3.9, y + 0.30, 3.66, 0.4, t, 9.5, ACC_SOFT, ACC_DK, True)

    tf = tb(s, M, 6.04, 6.4, 0.26)
    para(tf, "四周里程碑", 10, MUTED, True, first=True, line=1.0)
    ms = [("W1", "契约 · 外壳 · 数据层"), ("W2", "甘特 · 任务 · 课表 · AI"),
          ("W3", "摄入 · 统计 · 首次出包"), ("W4", "整合 · 安装包 · 答辩")]
    for i, (w_, d) in enumerate(ms):
        x = M + i * 2.92
        chip(s, x, 6.32, 0.62, 0.28, w_, 8.5, CARD, GRAY, True)
        tf = tb(s, x + 0.70, 6.33, 2.1, 0.26)
        para(tf, d, 8.5, GRAY, first=True, line=1.0)


'''
d = d[:start] + new_team + d[end:]
open(p, "w", encoding="utf-8").write(d)
ast.parse(d)
print("team slide rebuilt with avatars")
