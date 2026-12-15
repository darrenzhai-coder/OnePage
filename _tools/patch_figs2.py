# -*- coding: utf-8 -*-
p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()

# fig1: tighter gap between panels
s = s.replace('gs = fig.add_gridspec(2, 1, height_ratios=[1.32, 1.0], hspace=0.72)',
              'gs = fig.add_gridspec(2, 1, height_ratios=[1.32, 1.0], hspace=0.5)')

# fig2: clearer label/value pairing
s = s.replace("        pos = [(4, 38), (52, 38), (4, 16), (52, 16)]\n"
              "        for (lx, ly), (key, val) in zip(pos, p[\"rows\"]):\n"
              "            ax.text(lx, ly + 8, key, fontsize=5.6, color=GRAY, fontproperties=prop, va=\"center\")\n"
              "            ax.text(lx, ly - 4, val, fontsize=6.2, color=INK, fontproperties=prop, va=\"center\")",
              "        pos = [(4, 38), (52, 38), (4, 10), (52, 10)]\n"
              "        for (lx, ly), (key, val) in zip(pos, p[\"rows\"]):\n"
              "            ax.text(lx, ly + 7, key, fontsize=5.6, color=GRAY, fontproperties=prop, va=\"center\")\n"
              "            ax.text(lx, ly - 4, val, fontsize=6.2, color=INK, fontproperties=prop, va=\"center\")")

# fig3: crop bottom whitespace
s = s.replace('    ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")\n    n = len(tree)',
              '    ax.set_xlim(0, 100); ax.set_ylim(17, 100); ax.axis("off")\n    n = len(tree)')

# fig4: crop bottom whitespace
s = s.replace('    fig = plt.figure(figsize=(W, 3.1))\n    ax = fig.add_axes([0, 0, 1, 1])\n    ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")',
              '    fig = plt.figure(figsize=(W, 2.95))\n    ax = fig.add_axes([0, 0, 1, 1])\n    ax.set_xlim(0, 100); ax.set_ylim(9, 96); ax.axis("off")')

# fig5: drop rotated label, crop bottom
s = s.replace('''    ax.text(xs[0] + w / 2 + 1.4, (ybot + ytop + h) / 2, "反馈闭环", fontsize=5.8, color=ACC,
            rotation=90, va="center", ha="left", fontproperties=prop)
''', '')
s = s.replace('    fig = plt.figure(figsize=(W, 3.0))\n    ax = fig.add_axes([0, 0, 1, 1])\n    ax.set_xlim(0, 100); ax.set_ylim(0, 100); ax.axis("off")',
              '    fig = plt.figure(figsize=(W, 2.75))\n    ax = fig.add_axes([0, 0, 1, 1])\n    ax.set_xlim(0, 100); ax.set_ylim(9, 94); ax.axis("off")')

# fig6: smaller labels, shorter text
s = s.replace('    label_h = 96', '    label_h = 78')
s = s.replace('''        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step2-timetable.png"),
         "（b）学期与课表 · 三种录入口"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step4-ai.png"),
         "（c）智能 · 一句话建任务"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step3-tasks.png"),
         "（d）冷启动 · 首批任务"),''',
'''        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step2-timetable.png"),
         "（b）学期与课表"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step4-ai.png"),
         "（c）一句话建任务"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step3-tasks.png"),
         "（d）冷启动示例"),''')
s = s.replace('fnt = ImageFont.truetype(r"C:\\Windows\\Fonts\\msyhbd.ttc", 62)',
              'fnt = ImageFont.truetype(r"C:\\Windows\\Fonts\\msyhbd.ttc", 48)')
s = s.replace('draw.text((10, row1_h + 14), "（a）工作台 · 甘特时间轴与泳道", fill="#2B2F36", font=fnt)',
              'draw.text((10, row1_h + 12), "（a）工作台 · 甘特时间轴", fill="#2B2F36", font=fnt)')
s = s.replace('draw.text((k * (small_w + gap) + 10, y + small_h + 12), label, fill="#2B2F36", font=fnt)',
              'draw.text((k * (small_w + gap) + 10, y + small_h + 10), label, fill="#2B2F36", font=fnt)')

open(p, "w", encoding="utf-8").write(s)
print("figure tweaks applied")
