# -*- coding: utf-8 -*-
import ast

# ---------- slides.py ----------
p = r"_tools\slides.py"
s = open(p, encoding="utf-8").read()

old_pts = '''        points=[("滴答清单", 28, 26), ("Forest", 18, 30), ("番茄 ToDo", 34, 24),
                ("Excel / 纸质", 22, 58), ("教务 App", 74, 82), ("OnePage", 80, 66)],'''
new_pts = '''        points=[("滴答清单", 30, 32, "r"), ("Forest", 18, 24, "r"), ("番茄 ToDo", 41, 21, "b"),
                ("Excel / 纸质", 22, 58, "r"), ("教务 App", 72, 82, "l"), ("OnePage", 78, 62, "r")],'''
assert old_pts in s, "points anchor"
s = s.replace(old_pts, new_pts)

old_img = '''        image="fig3_functions.png",
        bottom="范围层先定功能够不够，结构层再定页面怎么排——我们没有先画界面再想功能。",'''
new_img = '''        cuts=[("移动端", "教室里想起的事记不了", "托盘热键 + 截图 / 粘贴摄入"),
              ("云端协作", "小组任务无法实时同步", "本地小组承接：分工 / 纪要 / 交付物"),
              ("教务对接", "课表仍要人工操作", "课表 CSV 导入 + OCR 确认面板")],
        bottom="范围层先定功能够不够，结构层再定页面怎么排——我们没有先画界面再想功能。",'''
assert old_img in s, "image anchor"
s = s.replace(old_img, new_img)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------- build_outline.py ----------
p2 = r"_tools\build_outline.py"
t = open(p2, encoding="utf-8").read()
old_b = '''    elif k == "pillars":
        for n, t, d in sl["pillars"]:
            lines.append(f"- **{n} {t}**：{d}")
        lines.append(f"**配图**：功能结构图（图 3，见课程报告第五章）")
        lines.append(f"**结论**：{sl['bottom']}")'''
new_b = '''    elif k == "pillars":
        for n, t, d in sl["pillars"]:
            lines.append(f"- **{n} {t}**：{d}")
        lines.append("**主动砍掉的三件事（代价 → 补偿）**：")
        for a, cost, comp in sl["cuts"]:
            lines.append(f"- {a}：代价是{cost}；补偿是{comp}")
        lines.append(f"**结论**：{sl['bottom']}")'''
assert old_b in t, "bullets anchor"
t = t.replace(old_b, new_b)
open(p2, "w", encoding="utf-8").write(t)
ast.parse(t)
print("patched slides.py + build_outline.py")
