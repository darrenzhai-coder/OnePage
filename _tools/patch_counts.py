# -*- coding: utf-8 -*-
import ast

p = r"_tools\content1.py"
c = open(p, encoding="utf-8").read()
c = c.replace("最终收敛为 5 个功能组、24 个功能单元（图 3）",
              "最终收敛为 5 个功能组、20 个功能单元（图 3）")
open(p, "w", encoding="utf-8").write(c)
ast.parse(c)

p = r"_tools\slides.py"
s = open(p, encoding="utf-8").read()
s = s.replace("这四根支柱是我们反复砍功能之后剩下的。左边是产品的范围层：六个功能组、二十四个功能单元。",
              "这四根支柱是我们反复砍功能之后剩下的。右边是我们主动砍掉的三件事——每一条都写明了代价和补偿。")
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("count + script fixes applied")
