# -*- coding: utf-8 -*-
import ast

# --- figures: ACC_DK palette ---
p = r"_tools\build_figures.py"
f = open(p, encoding="utf-8").read()
if "ACC_DK =" not in f:
    f = f.replace('BLUE = "#2F6F9F"', 'BLUE = "#2F6F9F"\nACC_DK = "#8A4F18"')
open(p, "w", encoding="utf-8").write(f)
ast.parse(f)

# --- content1: insert 图1 after the JTBD conclusion ---
p = r"_tools\content1.py"
c = open(p, encoding="utf-8").read()
old = '''    ("p", "这句话推出三条硬约束，后面所有设计都必须服从：**录入成本必须极低**（否则用户回到备忘录）；"'''
new = '''    ("fig", "fig1_mapping.png", "图 1　痛点—需求—产品能力映射（对应课程要求①；来源：团队盘点 + ［2］§1.1，非用户调研）"),
    ("p", "这句话推出三条硬约束，后面所有设计都必须服从：**录入成本必须极低**（否则用户回到备忘录）；"'''
assert old in c
c = c.replace(old, new, 1)
open(p, "w", encoding="utf-8").write(c)
ast.parse(c)

# --- build_report: figure sizes ---
p = r"_tools\build_report.py"
b = open(p, encoding="utf-8").read()
b = b.replace('"fig1_interview.png": 14.4,', '"fig1_mapping.png": 14.0,')
b = b.replace('"fig2_persona.png": 14.6,', '"fig2_persona.png": 14.0,')
open(p, "w", encoding="utf-8").write(b)
ast.parse(b)
print("figure wiring updated")
