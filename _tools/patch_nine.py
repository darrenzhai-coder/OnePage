# -*- coding: utf-8 -*-
import ast
p = r"_tools\content2.py"
s = open(p, encoding="utf-8").read()

old = '''    ("p", "本章按课程要求逐项说明每位同学的工作内容，并在每章标题下标注主笔人。"
          "文中的 hhy / jcy / zfk / szh 是项目内部代号（见［3］），提交前请替换为真实姓名与学号。"),'''
new = '''    ("p", "本章按课程要求逐项说明每位同学的工作内容，并在每章标题下标注主笔人。"
          "文中的 hhy / jcy / zfk / szh / ljj 是项目内部代号（见［3］），提交前请替换为真实姓名与学号。"),'''
assert old in s
s = s.replace(old, new)

old = '''    ("table", "表 14　小组分工与交付物（来源：［3］分工总表 §2）",'''
new = '''    ("table", "表 14　小组分工与交付物（来源：［3］分工总表 §2；ljj 的文稿与材料分工为后期补充，不在原契约内）",'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("9 章代号与表 14 来源已补 ljj")
