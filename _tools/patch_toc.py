# -*- coding: utf-8 -*-
import ast
p = r"_tools\qa_word.py"
q = open(p, encoding="utf-8").read()
q = q.replace('    toc.Range.Font.Size = 10.5', '    toc.Range.Font.Size = 9.5')
q = q.replace('    toc.Range.ParagraphFormat.SpaceBefore = 0\n    toc.Range.ParagraphFormat.SpaceAfter = 0',
              '    toc.Range.ParagraphFormat.SpaceBefore = 0\n    toc.Range.ParagraphFormat.SpaceAfter = 0\n'
              '    toc.Range.ParagraphFormat.LineSpacingRule = 0')
open(p, "w", encoding="utf-8").write(q)
ast.parse(q)
print("toc font -> 9.5")
