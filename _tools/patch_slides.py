# -*- coding: utf-8 -*-
import ast, re

p = r"_tools\slides.py"
s = open(p, encoding="utf-8").read()

s = s.replace('缺的是"看得见"和"记得下来"', '缺的是「看得见」和「记得下来」')
s = s.replace('为了解决"每个专业、每个阶段用法都不一样"', '为了解决「每个专业、每个阶段用法都不一样」')
s = s.replace('我们的答案是"做脏活"', '我们的答案是「做脏活」')

start = s.index('talk="这张图不是设计稿')
end = s.index('每天要打开的工具。",', start) + len('每天要打开的工具。",')
new_talk = ('talk="这张图不是设计稿，是跑在 Windows 上的真实截图。三个细节：泳道是按任务类型分的道，'
            '解决「哪类事挤在一起」；今日线是一条贯穿全高的红线，解决「现在到底在哪」；'
            '右下角的 AI 建议解决「今天先做哪件」。我们没有做花哨的动画，因为这是每天要打开的工具。",')
s = s[:start] + new_talk + s[end:]

open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("slides.py OK, lines:", s.count(chr(10)) + 1)
