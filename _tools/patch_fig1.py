# -*- coding: utf-8 -*-
p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()

old = '''    ax2.axvspan(4.55, 7.9, ymin=0, ymax=1, color="#FDF4E8", zorder=0)
    ax2.text(7.75, 4.72, "真需求区（高频 + 现有方案不满意）", fontsize=9.2,
             ha="right", va="top", color=ACC, fontproperties=prop)'''
new = '''    ax2.add_patch(patches.Rectangle((4.55, 0.92), 3.4, 1.58, color="#FDF4E8", zorder=0))
    ax2.text(4.66, 1.0, "真需求区：高频 + 现有方案不满意", fontsize=8.8,
             ha="left", va="bottom", color=ACC, fontproperties=prop)'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
print("patched fig1 zone")
