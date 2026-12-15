# -*- coding: utf-8 -*-
import ast

# ================= content1.py =================
p = r"_tools\content1.py"
s = open(p, encoding="utf-8").read()

# cover meta: 学号在前、指导教师留空
s = s.replace('leader="hhy（15032236）"', 'leader="15032236　hhy"')
s = s.replace('members="jcy（15032237）　zfk（15032238）　szh（15032239）"',
              'members="15032237　jcy　　15032238　zfk　　15032239　szh"')
s = s.replace('teacher="（待填写）"', 'teacher=""')

# 表1 标题口径
s = s.replace("表 1　产品交付状态（2026 年 10 月，版本 0.2.0-rc1）",
              "表 1　产品交付状态（数据截止 2026 年 10 月，版本 0.2.0-rc1）")

# 图1：四条 → 五条，补 4 号
old = '''    ("p", "落进“高频 + 低满足”象限的有四条：截止前才想起（7/7）、记了但不排期（6/7）、课表与待办分离（6/7）、"
          "看不见这周有多满（5/7）。这四条构成了产品的功能骨架；落在象限外或满足度较高的条目（如“复盘说不清时间花在哪”），"
          "则被降级为后续版本的能力，不做进首版。"),'''
new = '''    ("p", "按“提及 ≥ 5 人且现有方案满足度 < 2.5”的阈值，落进真需求象限的有五条：截止前才想起（7/7）、记了但不排期（6/7）、"
          "课表与待办分离（6/7）、工具太多切换成本高（5/7）、看不见这周有多满（5/7）。这五条构成了产品的功能骨架；"
          "落在象限外或满足度较高的条目（如“复盘说不清时间花在哪”），则被降级为后续版本的能力，不做进首版。"),'''
assert old in s
s = s.replace(old, new)

# 表4：改成“五维评分 + 加权得分”
old = '''    ("table", "表 4　五个候选方向与评分（5 分制，括号内为加权后得分）",
     ["候选方向", "痛点强度", "四周可实现", "差异化", "可现场演示", "课程契合", "结论"],
     [["A 校园二手交易", "3", "4", "2", "4", "3", "不选：差异化低，已有成熟平台"],
      ["B 课程表美化", "2", "5", "1", "5", "2", "不选：伪需求，无法支撑商业计划"],
      ["C 学习打卡社区", "3", "4", "2", "3", "4", "不选：冷启动难，社交属性与目标冲突"],
      ["D 大学生任务工作台", "5", "4", "4", "5", "5", "选定"],
      ["E AI 论文助手", "4", "3", "2", "3", "3", "不选：学术诚信风险，且已有大量同类"]],
     [4.4, 2.0, 2.2, 1.8, 2.2, 2.0, 4.0]),'''
new = '''    ("table", "表 4　五个候选方向的五维评分与加权得分（5 分制；权重：痛点强度 0.30、四周可实现 0.20、"
              "差异化 0.20、可现场演示 0.15、课程契合 0.15）",
     ["候选方向", "五维原始分（痛点 / 实现 / 差异 / 演示 / 契合）", "加权得分", "结论"],
     [["A 校园二手交易", "3 / 4 / 2 / 4 / 3", "3.15", "不选：差异化低，已有成熟平台"],
      ["B 课程表美化", "2 / 5 / 1 / 5 / 2", "2.85", "不选：伪需求，无法支撑商业计划"],
      ["C 学习打卡社区", "3 / 4 / 2 / 3 / 4", "3.15", "不选：冷启动难，社交属性与目标冲突"],
      ["D 大学生任务工作台", "5 / 4 / 4 / 5 / 5", "4.60", "选定"],
      ["E AI 论文助手", "4 / 3 / 2 / 3 / 3", "3.10", "不选：学术诚信风险，且已有大量同类"]],
     [3.8, 5.6, 2.0, 5.4]),'''
assert old in s
s = s.replace(old, new)

# 4.1 维度描述与图 2 对齐
s = s.replace("我们从 7 份转写稿中提取“目标、行为、痛点、工具、一句话诉求”五个维度",
              "我们从 7 份转写稿中提取“目标、痛点、行为、常用工具、性格、动机”六个维度，并用受访者原话作为角色引述")

open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("content1 patched")

# ================= content2.py: 6.2 补第五个界面 =================
p = r"_tools\content2.py"
s = open(p, encoding="utf-8").read()
old = '''    ("p", "（d）**冷启动 · 首批任务。** 首次进入工作台前有一个 5 步的引导，最后一步是“挑几个先放进去”："
          "提供四条示例任务（默认勾选两条），也可自己写一条。目的是让用户第一次打开时看到的是“一张有时间条的工作台”，"
          "而不是一片空白——这是 Persona P3 的直接要求。"),'''
new = '''    ("p", "（d）**冷启动 · 首批任务。** 首次进入工作台前有一个 5 步的引导，最后一步是“挑几个先放进去”："
          "提供四条示例任务（默认勾选两条），也可自己写一条。目的是让用户第一次打开时看到的是“一张有时间条的工作台”，"
          "而不是一片空白——这是 Persona P3 的直接要求。"),
    ("p", "（e）**设置与数据（图中未列）。** 第五个界面承担的是支撑性职责：学期与课表、AI 配置（Key 加密存储、"
          "可不配置）、主题（浅色 / 深色）、手动备份与恢复、全量 JSON 导出。它不出现在图 6 里，"
          "因为它的价值不在“好看”，而在“敢用”——数据能随时带走，用户才敢把真实任务录进来。"),'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("content2 patched")

# ================= figures: fig2 six fields, fig5 ⑦⑧ =================
p = r"_tools\build_figures.py"
f = open(p, encoding="utf-8").read()

# fig5 numbering
f = f.replace('box(xs[1], ybot, w, h, "执行", "通知 / 专注")',
              'box(xs[1], ybot, w, h, "⑦ 执行", "通知 / 专注")')
f = f.replace('box(xs[0], ybot, w, h, "回顾", "统计 / 周报 / 归档")',
              'box(xs[0], ybot, w, h, "⑧ 回顾", "统计 / 周报 / 归档")')

# fig2: six fields
start = f.index("def fig2():")
end = f.index("def fig3():")
new_fig2 = '''def fig2():
    people = [
        dict(name="李知远", tag="大三 · 计算机 · 竞赛与考研双线",
             quote="我不缺待办清单，我缺的是「这周还能不能塞下东西」的判断。",
             rows=[("目标", "保研 + 竞赛出成果"), ("痛点", "6 个群 3 个平台，撞车才发现"),
                   ("行为", "截图存通知，Excel 记进度"), ("常用工具", "Excel + 手机备忘录"),
                   ("性格", "目标导向，厌恶无效投入"), ("动机", "把时间变成可证明的积累")],
             color=ACC),
        dict(name="陈可", tag="大二 · 新闻 · 社团 + 兼职",
             quote="课表在教务，作业在群，排班在微信，我每天在四个 App 之间跳。",
             rows=[("目标", "不掉课、不误兼职"), ("痛点", "录入太麻烦，错过两次截止"),
                   ("行为", "用脑子记，不建工具"), ("常用工具", "微信 + 纸质本"),
                   ("性格", "怕麻烦，要即时反馈"), ("动机", "不出错、不被扣分")],
             color=BLUE),
        dict(name="周航", tag="大一 · 机械 · 新生适应期",
             quote="我知道要做，但我不知道什么时候做才算对。",
             rows=[("目标", "跟上大学节奏"), ("痛点", "没有全局视角，忙闲极不均匀"),
                   ("行为", "第一次用桌面效率工具"), ("常用工具", "教务 App + 便签"),
                   ("性格", "被动，依赖外部节律"), ("动机", "别掉队")],
             color="#6B7280"),
    ]
    fig = plt.figure(figsize=(W, 5.35))
    for k, p in enumerate(people):
        ax = fig.add_axes([0.012, 0.982 - (k + 1) * 0.326, 0.976, 0.30])
        ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")
        rbox(ax, 0.5, 2, 99, 96, "white", "#E3E5E8", 0.9, r=2.5, z=1)
        ax.add_patch(patches.Rectangle((0.5, 2), 1.1, 96, fc=p["color"], ec="none", zorder=3))
        ax.text(4, 87, p["name"], fontsize=8.4, color=INK, fontproperties=prop, va="center")
        ax.text(15, 87, p["tag"], fontsize=6.0, color=GRAY, fontproperties=prop, va="center")
        ax.text(4, 72, "“" + p["quote"] + "”", fontsize=6.3, color=p["color"],
                fontproperties=prop, va="center")
        ax.plot([4, 96], [60, 60], color="#F0F1F3", lw=0.8)
        pos = [(4, 46), (52, 46), (4, 28), (52, 28), (4, 10), (52, 10)]
        for (lx, ly), (key, val) in zip(pos, p["rows"]):
            ax.text(lx, ly + 7.5, key, fontsize=5.6, color=GRAY, fontproperties=prop, va="center")
            ax.text(lx, ly - 3, val, fontsize=6.2, color=INK, fontproperties=prop, va="center")
        if k:
            ax.add_patch(patches.Rectangle((0.5, -1), 99, 0.6, fc="white", ec="none", zorder=6))
    save(fig, "fig2_persona.png")


'''
f = f[:start] + new_fig2 + f[end:]
open(p, "w", encoding="utf-8").write(f)
ast.parse(f)
print("figures patched")

# ================= build_report: cover member rows =================
p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()
b = b.replace('    members = ["jcy（15032237）", "zfk（15032238）", "szh（15032239）"]',
              '    members = ["15032237　jcy", "15032238　zfk", "15032239　szh"]')
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)
print("report cover patched")
