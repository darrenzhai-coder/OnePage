# -*- coding: utf-8 -*-
import ast

# ---------- 1. ljj 的圆形照片头像（与 hhy/szh 同一套处理） ----------
p = r"_tools\make_avatars_clean.py"
c = open(p, encoding="utf-8").read()
c = c.replace('    build("hhy.jpg", "hhy")\n    build("szh.jpg", "szh")',
              '    build("hhy.jpg", "hhy")\n    build("szh.jpg", "szh")\n    build("ljj.jpg", "ljj")')
open(p, "w", encoding="utf-8").write(c)
ast.parse(c)

# ---------- 2. slides_v2：五个人 ----------
p = r"_tools\slides_v2.py"
s = open(p, encoding="utf-8").read()
s = s.replace('title="四个人，四块地，一套契约"', 'title="五个人，五块地，一套契约"')
s = s.replace('lead="不是四个人写同一份代码，是四个人各自交付、一个人整合。"',
              'lead="不是五个人写同一份代码，是五个人各自交付、一个人整合。"')
s = s.replace('("4 人 × 4 周", "从选题到可安装")', '("5 人 × 4 周", "从选题到可安装")')
old = '''            ("szh", "统计 · 测试 · 打包", "Stats · QA · Packaging", "完成率与时长统计、冒烟脚本、NSIS 打包、验收"),
        ],'''
new = '''            ("szh", "统计 · 测试 · 打包", "Stats · QA · Packaging", "完成率与时长统计、冒烟脚本、NSIS 打包、验收"),
            ("ljj", "文稿与材料", "Writing & Materials", "课程报告统稿、PPT 提纲与讲稿、答辩预案与对外材料"),
        ],'''
assert old in s
s = s.replace(old, new)
s = s.replace('"先把人讲清楚。四个人、四块互不重叠的地：hhy 做数据层和甘特主页，jcy 做录入和课表，"',
              '"先把人讲清楚。五个人、五块互不重叠的地：hhy 做数据层和甘特主页，jcy 做录入和课表，"')
s = s.replace('"zfk 是唯一的 Rust 维护人，负责外壳、系统集成和 AI，szh 做统计、集成测试和打包。"',
              '"zfk 是唯一的 Rust 维护人，负责外壳、系统集成和 AI，szh 做统计、集成测试和打包，'
              'ljj 负责文稿与材料——报告统稿、PPT 提纲和答辩预案。"')
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------- 3. build_deck：五卡纵向布局 ----------
p = r"_tools\build_deck.py"
d = open(p, encoding="utf-8").read()
start = d.index("def s_team(prs, sl, total):")
end = d.index("def s_agenda(prs, sl, total):")
new_team = '''def s_team(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    n = len(sl["members"])
    gap = 0.14
    w = (CW - gap * (n - 1)) / n
    for i, (code, role_cn, role_en, desc) in enumerate(sl["members"]):
        x = M + i * (w + gap)
        rect(s, x, 2.26, w, 2.66, fill=CARD, line=None, radius=0.06)
        pic = os.path.join(ASSETS, "avatar_%s.png" % code)
        if not os.path.exists(pic):
            pic = os.path.join(ASSETS, "avatar_jcy.png")
        s.shapes.add_picture(pic, Inches(x + (w - 0.96) / 2), Inches(2.42),
                             Inches(0.96), Inches(0.96))
        tf = tb(s, x + 0.08, 3.50, w - 0.16, 0.30)
        para(tf, code, 13.5, INK, True, PP_ALIGN.CENTER, first=True, line=1.0)
        tf = tb(s, x + 0.10, 3.86, w - 0.20, 0.28)
        para(tf, role_cn, 9.4, ACC, True, PP_ALIGN.CENTER, first=True, line=1.05)
        tf = tb(s, x + 0.10, 4.10, w - 0.20, 0.22)
        para(tf, role_en, 6.8, MUTED, False, PP_ALIGN.CENTER, first=True, line=1.0)
        tf = tb(s, x + 0.12, 4.34, w - 0.24, 0.50)
        para(tf, desc, 7.8, GRAY, False, PP_ALIGN.CENTER, first=True, line=1.28)

    y = 5.10
    tf = tb(s, M, y, 2.2, 0.26)
    para(tf, "协作机制", 10, MUTED, True, first=True, line=1.0)
    for i, t in enumerate(sl["tri"]):
        chip(s, M + i * 3.9, y + 0.30, 3.66, 0.4, t, 9.5, ACC_SOFT, ACC_DK, True)

    tf = tb(s, M, 6.02, 6.4, 0.26)
    para(tf, "四周里程碑", 10, MUTED, True, first=True, line=1.0)
    ms = [("W1", "契约 · 外壳 · 数据层"), ("W2", "甘特 · 任务 · 课表 · AI"),
          ("W3", "摄入 · 统计 · 首次出包"), ("W4", "整合 · 安装包 · 答辩")]
    for i, (w_, d) in enumerate(ms):
        x = M + i * 2.92
        chip(s, x, 6.28, 0.62, 0.28, w_, 8.5, CARD, GRAY, True)
        tf = tb(s, x + 0.70, 6.29, 2.1, 0.26)
        para(tf, d, 8.5, GRAY, first=True, line=1.0)


'''
d = d[:start] + new_team + d[end:]
open(p, "w", encoding="utf-8").write(d)
ast.parse(d)
print("five-member team slide ready")
