# -*- coding: utf-8 -*-
"""Report figures, designed at final print width (5.7 in = 14.5 cm) so text stays legible."""
import os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager, patches
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "交付物", "figures")
os.makedirs(OUT, exist_ok=True)

YAHEI = r"C:\Windows\Fonts\msyh.ttc"
font_manager.fontManager.addfont(YAHEI)
prop = font_manager.FontProperties(fname=YAHEI)
plt.rcParams["font.family"] = prop.get_name()
plt.rcParams["axes.unicode_minus"] = False
plt.rcParams["font.size"] = 7

ACC = "#C0762A"
INK = "#2B2F36"
GRAY = "#8A9099"
LIGHT = "#EDEEF0"
BLUE = "#2F6F9F"
ACC_DK = "#8A4F18"
W = 5.7            # inches == print width


def save(fig, name):
    path = os.path.join(OUT, name)
    fig.savefig(path, dpi=300, facecolor="white", bbox_inches="tight", pad_inches=0.03)
    plt.close(fig)
    print("wrote", name, os.path.getsize(path))


def rbox(ax, x, y, w, h, fc, ec="none", lw=0.8, r=1.2, z=2):
    ax.add_patch(patches.FancyBboxPatch((x, y), w, h,
                                        boxstyle="round,pad=0,rounding_size=%s" % r,
                                        fc=fc, ec=ec, lw=lw, zorder=z))


def fig1():
    """图1 痛点—需求—产品能力 映射（团队盘点，非用户调研）。"""
    pains = ["信息分散在多个入口", "只有数量没有容量", "录入成本高", "记录不产生行动", "校园节律无处安放"]
    needs = ["统一入口", "容量视角", "低录入成本", "记录即排期"]
    caps = ["托盘热键 / 截图 / 课表", "甘特时间轴 + 空闲时段", "一句话 / 一张截图建任务", "紧迫度排序 + 时间块"]
    links = {0: 0, 1: 1, 2: 2, 3: 3, 4: 1}   # pain idx -> need idx

    fig = plt.figure(figsize=(W, 3.5))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")

    ax.text(11, 95, "我们观察到的摩擦", fontsize=7.4, color=GRAY, ha="center", fontproperties=prop)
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


def fig3():
    tree = {
        "工作台（主页）": ["甘特时间轴", "泳道与筛选", "拖拽改期", "今日线与逾期"],
        "任务中心": ["新建 / 编辑", "子任务与依赖", "优先级与类型", "回收站"],
        "学期与课表": ["学期 / 周次", "课程与单双周", "周课表", "一键转时间块"],
        "智能能力": ["一句话建任务", "截图 / 粘贴识别", "紧迫度排序", "每日建议"],
        "回顾与设置": ["完成率统计", "时间分布", "备份与恢复", "主题与快捷键"],
    }
    fig = plt.figure(figsize=(W, 3.15))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 100); ax.set_ylim(17, 100); ax.axis("off")
    n = len(tree)
    xs = [10.5 + i * 19.8 for i in range(n)]
    rbox(ax, 30, 88, 40, 9, INK, "none", r=1.2)
    ax.text(50, 92.5, "寸页流年 · OnePage 功能结构", color="white", fontsize=7.4,
            ha="center", va="center", fontproperties=prop)
    ax.plot([50, 50], [88, 80], color=GRAY, lw=0.7)
    ax.plot([xs[0], xs[-1]], [80, 80], color=GRAY, lw=0.7)
    for i, (group, leaves) in enumerate(tree.items()):
        x = xs[i]
        ax.plot([x, x], [80, 72], color=GRAY, lw=0.7)
        rbox(ax, x - 8.6, 64, 17.2, 8, ACC, "none", r=1.0)
        ax.text(x, 68, group, color="white", fontsize=6.6, ha="center", va="center",
                fontproperties=prop)
        for j, leaf in enumerate(leaves):
            ly = 52 - j * 11
            top = 64 if j == 0 else ly + 8 + 3
            ax.plot([x, x], [top, ly + 8], color="#D8DBDF", lw=0.6, zorder=1)
            rbox(ax, x - 8.2, ly, 16.4, 8, "#FAFAFB", "#D8DBDF", 0.6, r=0.9)
            ax.text(x, ly + 4, leaf, color=INK, fontsize=6.2, ha="center", va="center",
                    fontproperties=prop)
    save(fig, "fig3_functions.png")


def fig4():
    ia = [
        ("工作台", ["时间轴视图", "周 / 月 / 学期", "泳道与筛选"]),
        ("我的模块", ["固定模块位", "内置模块", "插件宿主（预留）"]),
        ("智能", ["AI 助手", "截图 / 粘贴摄入", "每日建议"]),
        ("统计与回顾", ["本周完成率", "类型时长分布", "周报导出"]),
        ("设置", ["学期与课表", "数据与备份", "主题 / AI 配置"]),
    ]
    fig = plt.figure(figsize=(W, 2.95))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 100); ax.set_ylim(9, 96); ax.axis("off")
    rbox(ax, 1, 40, 16, 16, INK, "none", r=1.2)
    ax.text(9, 51, "OnePage", color="white", fontsize=7.6, ha="center", va="center",
            fontproperties=prop)
    ax.text(9, 44.5, "桌面工作台", color="#C9CDD3", fontsize=5.8, ha="center", va="center",
            fontproperties=prop)
    ys = [82, 65.5, 49, 32.5, 16]
    for (nav, subs), y in zip(ia, ys):
        ax.plot([17, 24], [48, y + 4], color="#C9CDD3", lw=0.7, zorder=1)
        rbox(ax, 24, y, 19, 8, ACC, "none", r=0.9)
        ax.text(33.5, y + 4, nav, color="white", fontsize=6.8, ha="center", va="center",
                fontproperties=prop)
        for k, sub in enumerate(subs):
            sy = y + 5.6 - k * 4.4
            ax.plot([43, 50], [y + 4, sy + 1.6], color="#D8DBDF", lw=0.6, zorder=0)
            rbox(ax, 50, sy, 48, 3.6, "#FAFAFB", "#D8DBDF", 0.6, r=0.7)
            ax.text(52, sy + 1.8, sub, color=INK, fontsize=6.0, va="center",
                    fontproperties=prop)
    save(fig, "fig4_ia.png")


def fig5():
    fig = plt.figure(figsize=(W, 2.6))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 100); ax.set_ylim(23, 94); ax.axis("off")

    def box(x, y, w, h, t1, t2, fc="#FAFAFB", ec="#D8DBDF", tc=INK, bold=False):
        rbox(ax, x, y, w, h, fc, ec, 0.7, r=1.0)
        ax.text(x + w / 2, y + h * 0.62, t1, ha="center", va="center", color=tc,
                fontsize=6.4, fontproperties=prop, fontweight="bold" if bold else "normal")
        ax.text(x + w / 2, y + h * 0.26, t2, ha="center", va="center", color=tc,
                fontsize=5.7, fontproperties=prop)

    def arr(x1, y1, x2, y2, color=GRAY, ls="-"):
        ax.annotate("", xy=(x2, y2), xytext=(x1, y1),
                    arrowprops=dict(arrowstyle="-|>", color=color, lw=0.9,
                                    ls=ls, shrinkA=1, shrinkB=1))

    w, h, g = 21.5, 15, 3.3
    xs = [1 + i * (w + g) for i in range(4)]
    ytop = 68
    box(xs[0], ytop, w, h, "① 输入", "截图 / 粘贴 / 一句话", fc="#FDF4E8", ec=ACC)
    box(xs[1], ytop, w, h, "② 解析", "OCR + 规则抽取")
    box(xs[2], ytop, w, h, "③ 确认面板", "可改 / 批量 / 去重")
    box(xs[3], ytop, w, h, "④ 落库", "SQLite 本地优先", fc=INK, ec=INK, tc="white", bold=True)
    for i in range(3):
        arr(xs[i] + w + 0.4, ytop + h / 2, xs[i + 1] - 0.4, ytop + h / 2)

    ybot = 40
    box(xs[3], ybot, w, h, "⑤ 排序与排期", "紧迫度 + 空闲时段", fc="#FDF4E8", ec=ACC)
    box(xs[2], ybot, w, h, "⑥ 甘特视图", "起止与冲突", fc=INK, ec=INK, tc="white", bold=True)
    box(xs[1], ybot, w, h, "⑦ 执行", "通知 / 专注")
    box(xs[0], ybot, w, h, "⑧ 回顾", "统计 / 周报 / 归档")
    arr(xs[3] + w / 2, ytop - 0.4, xs[3] + w / 2, ybot + h + 0.4)
    for i in (3, 2, 1):
        arr(xs[i] - 0.4, ybot + h / 2, xs[i - 1] + w + 0.4, ybot + h / 2)

    arr(xs[0] + w / 2, ybot - 0.4, xs[0] + w / 2, ytop + h + 0.6, color=ACC, ls=(0, (3, 2)))
    ax.text(50, 28, "闭环：录入成本越低、看起来越省事，用户才会持续使用；每周回顾又成为下一周排期的输入。",
            fontsize=6.0, color=GRAY, ha="center", va="center", fontproperties=prop)
    save(fig, "fig5_flow.png")


def fig6():
    base = os.path.join(ROOT, "artifacts", "phase5", "a3", "bars-light-fixed.png")
    shots = [
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step2-timetable.png"),
         "（b）学期与课表"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step4-ai.png"),
         "（c）一句话建任务"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step3-tasks.png"),
         "（d）冷启动示例"),
    ]
    CW_ = 2400
    gap = 16
    label_h = 78
    row1_h = 675            # only the used band of the app window
    small_w = (CW_ - 2 * gap) // 3
    small_h = int(small_w * 0.625)
    canvas_h = row1_h + label_h + small_h + label_h + 10
    canvas = Image.new("RGB", (CW_, canvas_h), "white")
    draw = ImageDraw.Draw(canvas)
    fnt = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", 48)

    img1 = Image.open(base).convert("RGB").crop((0, 0, 2560, 720))
    img1 = img1.resize((CW_, row1_h), Image.LANCZOS)
    canvas.paste(img1, (0, 0))
    draw.text((10, row1_h + 12), "（a）工作台 · 甘特时间轴", fill="#2B2F36", font=fnt)

    y = row1_h + label_h
    for k, (path, label) in enumerate(shots):
        raw = Image.open(path).convert("RGB").crop((250, 85, 1030, 705))
        aw = int(small_h * raw.width / raw.height)
        im = raw.resize((aw, small_h), Image.LANCZOS)
        x = k * (small_w + gap) + (small_w - aw) // 2
        canvas.paste(im, (x, y))
        draw.rectangle([x - 1, y - 1, x + aw, y + small_h], outline="#E3E5E8", width=2)
        draw.text((k * (small_w + gap) + 10, y + small_h + 10), label, fill="#2B2F36", font=fnt)

    path = os.path.join(OUT, "fig6_prototype.png")
    canvas.save(path)
    print("wrote fig6_prototype.png", os.path.getsize(path))


if __name__ == "__main__":
    fig1(); fig2(); fig3(); fig4(); fig5(); fig6()
