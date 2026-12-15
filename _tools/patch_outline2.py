# -*- coding: utf-8 -*-
import ast

p = r"_tools\build_outline.py"
s = open(p, encoding="utf-8").read()

# 1) blank line before a bold paragraph that follows a bullet
old = '''        for b in bullets(s):
            if b.startswith(">") or b.startswith("**") or b.startswith("- "):
                L.append(b)
            else:
                L.append("- " + b)'''
new = '''        for b in bullets(s):
            if b.startswith(">") or b.startswith("**"):
                if L and L[-1].startswith("- "):
                    L.append("")
                L.append(b)
            elif b.startswith("- "):
                L.append(b)
            else:
                L.append("- " + b)'''
assert old in s
s = s.replace(old, new)

# 2) de-duplicate the label prefix in fallback / bottom
old = '''        lines.append(f"**失败预案**：{sl['fallback']}")'''
new = '''        _f = sl["fallback"]
        _f = _f[5:] if _f.startswith("演示预案：") else _f
        lines.append(f"**失败预案**：{_f}")'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("outline polish applied")
