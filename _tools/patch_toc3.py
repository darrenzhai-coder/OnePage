# -*- coding: utf-8 -*-
import ast
p = r"_tools\qa_word.py"
q = open(p, encoding="utf-8").read()
q = q.replace('    toc.Range.ParagraphFormat.LineSpacingRule = 0          # single',
              '    toc.Range.ParagraphFormat.LineSpacingRule = 0          # single')
q = q.replace('    doc.Range(0, 0)  # no-op',
              '    toc.Range.ParagraphFormat.LineSpacingRule = 4          # wdLineSpaceExactly\n'
              '    toc.Range.ParagraphFormat.LineSpacing = 10.5\n'
              '    doc.Range(0, 0)  # no-op')
open(p, "w", encoding="utf-8").write(q)
ast.parse(q)
print("toc line spacing exactly 10.5pt")
