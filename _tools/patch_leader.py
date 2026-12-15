# -*- coding: utf-8 -*-
import ast

# ---------- 1. outline builder: team tuples now have 4 fields ----------
p = r"_tools\build_outline.py"
o = open(p, encoding="utf-8").read()
o = o.replace('''        for code, role, desc in sl["members"]:
            L.append(f"- **{code}**｜{role}：{desc}")''',
'''        for code, role_cn, role_en, desc in sl["members"]:
            L.append(f"- **{code}**｜{role_cn} / {role_en}：{desc}")''')
open(p, "w", encoding="utf-8").write(o)
ast.parse(o)

# ---------- 2. slides_v2: zfk first, 组长 moved ----------
p = r"_tools\slides_v2.py"
s = open(p, encoding="utf-8").read()
old = '''        members=[
            ("hhy", "组长 · 数据与甘特", "Lead · Data & Gantt", "数据库与迁移、甘特主页、任务 CRUD、整合与统稿"),
            ("jcy", "录入与课表", "Capture & Timetable", "托盘热键、OCR 摄入与确认面板、学期与周课表"),
            ("zfk", "外壳 · 系统 · AI", "Shell · System · AI", "路由与模块注册、托盘/通知、Rust 壳、AI 适配"),
            ("szh", "统计 · 测试 · 打包", "Stats · QA · Packaging", "完成率与时长统计、冒烟脚本、NSIS 打包、验收"),
            ("ljj", "文稿与材料", "Writing & Materials", "课程报告统稿、PPT 提纲与讲稿、答辩预案与对外材料"),
        ],'''
new = '''        members=[
            ("zfk", "组长 · 外壳与系统", "Lead · Shell & System",
             "路由与模块注册、托盘/通知、Rust 壳；契约冻结与每周整合"),
            ("hhy", "数据与甘特", "Data & Gantt", "数据库与迁移、甘特主页、任务 CRUD、撤销与回收站"),
            ("jcy", "录入与课表", "Capture & Timetable", "托盘热键、OCR 摄入与确认面板、学期与周课表"),
            ("szh", "统计 · 测试 · 打包", "Stats · QA · Packaging", "完成率与时长统计、冒烟脚本、NSIS 打包、验收"),
            ("ljj", "文稿与材料", "Writing & Materials", "报告统稿、PPT 提纲与讲稿、答辩预案与对外材料"),
        ],'''
assert old in s
s = s.replace(old, new)

s = s.replace('"先把人讲清楚。五个人、五块互不重叠的地：hhy 做数据层和甘特主页，jcy 做录入和课表，"',
              '"先把人讲清楚。五个人、五块互不重叠的地：zfk 是组长，也是唯一的 Rust 维护人，管外壳、系统集成和 AI；'
              'hhy 做数据层和甘特主页，jcy 做录入和课表，"')
s = s.replace('"zfk 是唯一的 Rust 维护人，负责外壳、系统集成和 AI，szh 做统计、集成测试和打包，'
              'ljj 负责文稿与材料——报告统稿、PPT 提纲和答辩预案。"',
              '"szh 做统计、集成测试和打包，ljj 负责文稿与材料——报告统稿、PPT 提纲和答辩预案。"')
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("team reordered: zfk as leader")
