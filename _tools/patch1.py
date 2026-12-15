import re, io, sys
p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()

# ---- fig1: zone + marker style ----
s = s.replace('ax2.axvspan(3.6, 7.6, ymin=0, ymax=1, color="#FDF4E8", zorder=0)',
              'ax2.axvspan(4.55, 7.9, ymin=0, ymax=1, color="#FDF4E8", zorder=0)')
s = s.replace('ax2.text(7.45, 4.72, "真需求区（高频 + 现有方案不满意）"', 'ax2.text(7.75, 4.72, "真需求区（高频 + 现有方案不满意）"')
s = s.replace('ax2.text(4.05, 1.15, "伪需求 / 待验证区"', 'ax2.text(2.55, 1.15, "伪需求 / 待验证区"')
s = s.replace('ax2.set_xlim(2.4, 7.8)', 'ax2.set_xlim(2.3, 8.0)')
s = s.replace("""        color = ACC if v >= 5 and sat < 2.5 else GRAY
        ax2.scatter([v], [sat], s=170, color=color, zorder=4, edgecolor="white", lw=1.5)
        ax2.text(v + 0.12, sat + 0.12, str(i + 1), fontsize=9, color="white",
                 fontproperties=prop_b, zorder=5,
                 bbox=dict(boxstyle="circle,pad=0.18", fc=color, ec="none"))""",
"""        color = ACC if v >= 5 and sat < 2.5 else GRAY
        ax2.scatter([v], [sat], s=190, color=color, zorder=4, edgecolor="white", lw=1.6)
        ax2.text(v + 0.16, sat + 0.16, str(i + 1), fontsize=9.5, color=color,
                 fontproperties=prop_b, zorder=5)""")

# ---- fig2: layout rewrite ----
old2 = s[s.index("    fig, axes = plt.subplots(1, 3, figsize=(13.2, 5.6))"):s.index('    save(fig, "fig2_persona.png")')]
new2 = '''    fig, axes = plt.subplots(1, 3, figsize=(13.2, 5.4))
    for ax, p in zip(axes, people):
        ax.set_xlim(0, 10); ax.set_ylim(0, 10); ax.axis("off")
        ax.add_patch(patches.FancyBboxPatch((0.3, 0.15), 9.4, 9.6,
                                            boxstyle="round,pad=0,rounding_size=0.4",
                                            fc="white", ec="#E3E5E8", lw=1.4, zorder=1))
        ax.add_patch(patches.Rectangle((0.3, 8.55), 9.4, 1.2, fc=p["color"], ec="none", zorder=2))
        ax.add_patch(patches.Circle((1.45, 8.02), 0.6, fc=p["color"], ec="white", lw=2.2, zorder=4))
        ax.text(1.45, 8.02, p["name"][0], color="white", ha="center", va="center",
                fontsize=15, fontproperties=prop_b, zorder=5)
        ax.text(0.95, 9.15, p["name"], color="white", fontsize=13, fontproperties=prop_b,
                va="center", zorder=5)
        ax.text(2.95, 9.15, p["tag"], color="white", fontsize=8.2, fontproperties=prop,
                va="center", zorder=5)
        ax.text(0.8, 7.05, p["quote"], fontsize=9.2, color=p["color"],
                fontproperties=prop, va="top")
        ys = [5.75, 4.25, 2.75, 1.25]
        for y, (k, v) in zip(ys, p["rows"]):
            ax.text(0.8, y, k, fontsize=8.6, color=GRAY, fontproperties=prop_b, va="top")
            ax.text(0.8, y - 0.5, v, fontsize=9.0, color=INK, fontproperties=prop, va="top")
    fig.tight_layout()
'''
s = s.replace(old2, new2)

# ---- fig3: connectors stop at boxes + tighter y ----
s = s.replace('            ax.plot([x, x], [64, ly + 6.2], color="#D8DBDF", lw=1.0, zorder=1)',
              '            ax.plot([x, x], [ly + 7.4 + 2.0 if j else 64, ly + 7.4], color="#D8DBDF", lw=1.0, zorder=1)')
s = s.replace('ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")\n    n = len(tree)',
              'ax.set_xlim(0, 100); ax.set_ylim(16, 100); ax.axis("off")\n    n = len(tree)')
s = s.replace('ax.text(1, 3, "范围层：先定义', 'ax.text(1, 18.5, "范围层：先定义')

# ---- fig5: dashed loop + tighter y ----
s = s.replace('    arrow(93, top - 0.4, 93, 52)\n    arrow(93, 52, 8.5, 52)\n    arrow(8.5, 52, 8.5, top - 0.2)',
'''    ax.annotate("", xy=(8.5, top - 0.2), xytext=(8.5, 52),
                arrowprops=dict(arrowstyle="-|>", color=ACC, lw=1.3, ls=(0, (4, 3)),
                                shrinkA=2, shrinkB=2))
    ax.plot([93, 93, 8.5], [top - 0.4, 52, 52], color=ACC, lw=1.3, ls=(0, (4, 3)))
    ax.text(50, 54.2, "反馈闭环", fontsize=8.6, color=ACC, ha="center", fontproperties=prop)''')
s = s.replace('ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")\n\n    def box',
              'ax.set_xlim(0, 101); ax.set_ylim(28, 88); ax.axis("off")\n\n    def box')
s = s.replace('ax.text(50, 24, "闭环：录入成本', 'ax.text(50, 31, "闭环：录入成本')
s = s.replace('ax.text(50, 12, "（虚线回环表示', 'ax.text(50, 28.5, "（虚线回环表示')

# ---- fig6: width math fix ----
s = s.replace('    small_w, small_h = 800, 500', '    small_w = (W - 2 * gap) // 3\n    small_h = int(small_w * 0.625)')
s = s.replace('    gap = 18\n    canvas_h', '    gap = 18\n    canvas_h')
open(p, "w", encoding="utf-8").write(s)
print("patched")
