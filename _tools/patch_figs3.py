# -*- coding: utf-8 -*-
import ast

p = r"_tools\build_figures.py"
f = open(p, encoding="utf-8").read()

start = f.index("def fig1():")
end = f.index("def fig3():")   # fig2 sits between

new = '''def fig1():
    """图1 痛点—需求—产品能力 映射（团队盘点，非用户调研）。"""
    pains = ["信息分散在多个入口", "只有数量没有容量", "录入成本高", "记录不产生行动", "校园节律无处安放"]
    needs = ["统一入口", "容量视角", "低录入成本", "记录即排期"]
    caps = ["托盘热键 / 截图 / 课表", "甘特时间轴 + 空闲时段", "一句话 / 一张截图建任务", "紧迫度排序 + 时间块"]
    links = {0: 0, 1: 1, 2: 2, 3: 3, 4: 1}   # pain idx -> need idx

    fig = plt.figure(figsize=(W, 3.5))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")

    ax.text(11, 95, "我们观察到的摩擦", fontsize=7.4, color=MUTED, ha="center", fontproperties=prop)
    ax.text(46, 95, "由此得到的需求", fontsize=7.4, color=ACC, ha="center", fontproperties=prop)
    ax.text(80, 95, "产品里的对应能力", fontsize=7.4, color=INK, ha="center", fontproperties=prop)

    py = [80, 66, 52, 38, 24]
    ny = [80, 60, 40, 20]
    cy = [80, 60, 40, 20]
    for i, t in enumerate(pains):
        rbox(ax, 2, py[i] - 5, 18, 10, "#FAFAFB", "#D8DBDF", 0.6, r=0.9)
        ax.text(11, py[i], t, fontsize=6.4, ha="center", va="center", color=INK, fontproperties=prop)
    for i, t in enumerate(needs):
        rbox(ax, 34, ny[i] - 5, 24, 10, "#FDF4E8", ACC, 0.7, r=0.9)
        ax.text(46, ny[i], t, fontsize=6.8, ha="center", va="center", color=ACC_DK, fontproperties=prop)
    for i, t in enumerate(caps):
        rbox(ax, 68, cy[i] - 5, 30, 10, "#FAFAFB", "#D8DBDF", 0.6, r=0.9)
        ax.text(83, cy[i], t, fontsize=6.2, ha="center", va="center", color=INK, fontproperties=prop)

    for pi, ni in links.items():
        ax.annotate("", xy=(33.6, ny[ni]), xytext=(20.4, py[pi]),
                    arrowprops=dict(arrowstyle="-|>", color="#C9CDD3", lw=0.7,
                                    shrinkA=1, shrinkB=1,
                                    connectionstyle="arc3,rad=0.0"))
    for i in range(4):
        ax.annotate("", xy=(67.6, cy[i]), xytext=(58.4, ny[i]),
                    arrowprops=dict(arrowstyle="-|>", color=ACC, lw=0.8, shrinkA=1, shrinkB=1))
    save(fig, "fig1_mapping.png")


def fig2():
    """图2 三类用户画像（合成形象，非访谈个体）。"""
    people = [
        dict(code="类型 A", tag="高密度 · 高自驱", color=ACC,
             rows=[("典型阶段", "大三下—大四：考研 / 保研 / 竞赛 / 实习并行"),
                   ("主要痛点", "排期靠脑子，两个截止撞在同一天才发现"),
                   ("对产品的要求", "把事放到一条时间轴上，并告诉我塞不塞得下"),
                   ("愿意付出什么", "愿意为效率付费，但要求比 Excel 更省事")]),
        dict(code="类型 B", tag="中密度 · 中自驱", color=BLUE,
             rows=[("典型阶段", "大二：课程 / 社团 / 兼职 / 考证交错"),
                   ("主要痛点", "录入太麻烦，宁可用脑子记，偶发误事"),
                   ("对产品的要求", "一句话、一张截图就能变成任务"),
                   ("愿意付出什么", "愿意为省事付费，反感复杂设置")]),
        dict(code="类型 C", tag="低密度 · 低自驱", color="#6B7280",
             rows=[("典型阶段", "大一：第一次独立管理时间"),
                   ("主要痛点", "没有全局视角，忙闲极不均匀"),
                   ("对产品的要求", "别让我配置，先给我能跑起来的默认工作台"),
                   ("愿意付出什么", "需要引导和默认值，付费意愿最低")]),
    ]
    fig = plt.figure(figsize=(W, 4.2))
    for k, p in enumerate(people):
        ax = fig.add_axes([0.012, 0.982 - (k + 1) * 0.325, 0.976, 0.30])
        ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")
        rbox(ax, 0.5, 2, 99, 96, "white", "#E3E5E8", 0.9, r=2.5, z=1)
        ax.add_patch(patches.Rectangle((0.5, 2), 1.1, 96, fc=p["color"], ec="none", zorder=3))
        ax.text(4, 84, p["code"], fontsize=8.2, color=INK, fontproperties=prop, va="center")
        ax.text(17, 84, p["tag"], fontsize=6.2, color=p["color"], fontproperties=prop, va="center")
        ax.plot([4, 96], [72, 72], color="#F0F1F3", lw=0.8)
        pos = [(4, 40), (51, 40), (4, 14), (51, 14)]
        for (lx, ly), (key, val) in zip(pos, p["rows"]):
            ax.text(lx, ly + 9, key, fontsize=5.4, color=GRAY, fontproperties=prop, va="center")
            ax.text(lx, ly + 1, val, fontsize=6.0, color=INK, fontproperties=prop, va="center")
    save(fig, "fig2_persona.png")


'''
f = f[:start] + new + f[end:]
# keep old fig2 out of the run list
f = f.replace("    fig1(); fig2(); fig3(); fig4(); fig5(); fig6()", "    fig1(); fig2(); fig3(); fig4(); fig5(); fig6()")
open(p, "w", encoding="utf-8").write(f)
ast.parse(f)
print("fig1/fig2 rewritten")
