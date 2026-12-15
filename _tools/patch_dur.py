# -*- coding: utf-8 -*-
p = r"_tools\slides.py"
s = open(p, encoding="utf-8").read()
old = 'no=4, kind="threecol", kicker="01 机会识别", duration="1:00"'
new = 'no=4, kind="threecol", kicker="01 机会识别", duration="0:50"'
assert old in s, "anchor not found"
open(p, "w", encoding="utf-8").write(s.replace(old, new))
print("slide 4 duration -> 0:50")
