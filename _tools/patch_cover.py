# -*- coding: utf-8 -*-
p = r"_tools\build_report.py"
s = open(p, encoding="utf-8").read()
old = '    members = ["15032237\u3000jcy", "15032238\u3000zfk", "15032239\u3000szh"]'
new = '    members = ["", "", ""]'
assert old in s, "member row anchor not found"
open(p, "w", encoding="utf-8").write(s.replace(old, new))
print("cover member rows blanked")
