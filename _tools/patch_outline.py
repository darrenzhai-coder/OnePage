# -*- coding: utf-8 -*-
import ast

# ---------- outline builder ----------
p = r"_tools\build_outline.py"
s = open(p, encoding="utf-8").read()

old = '''        for b in bullets(s):
            L.append(b if b.startswith(">") else "- " + b if not b.startswith("- ") else b)'''
new = '''        for b in bullets(s):
            if b.startswith(">") or b.startswith("**") or b.startswith("- "):
                L.append(b)
            else:
                L.append("- " + b)'''
assert old in s
s = s.replace(old, new)

old = '''        lines.append(f"**结论**：{sl['bottom']}")'''
new = '''        _b = sl["bottom"]
        _b = _b[3:] if _b.startswith("结论：") else _b
        lines.append(f"**结论**：{_b}")'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)

# ---------- slide text fixes ----------
p = r"_tools\slides.py"
t = open(p, encoding="utf-8").read()
t = t.replace("两分钟讲商业,最后一分钟讲团队和结论", "两分钟讲商业，最后一分钟讲团队和结论")
t = t.replace("让'这周到底有多满'变成一眼能看见的东西",
              "让「这周到底有多满」变成一眼能看见的东西")
open(p, "w", encoding="utf-8").write(t)
ast.parse(t)
print("outline fixes applied")
