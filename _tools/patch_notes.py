# -*- coding: utf-8 -*-
import ast
p = r"_tools\build_deck.py"
s = open(p, encoding="utf-8").read()
old = '''    for sl in SLIDES:
        RENDER[sl["kind"]](prs, sl, total)
        if sl["kind"] != "cover":
            foot(prs.slides[-1], sl["no"], total)'''
new = '''    for sl in SLIDES:
        RENDER[sl["kind"]](prs, sl, total)
        slide = prs.slides[-1]
        if sl["kind"] != "cover":
            foot(slide, sl["no"], total)
        notes = slide.notes_slide.notes_text_frame
        notes.text = "【口播 %s】%s" % (sl["duration"], sl["talk"])'''
assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("speaker notes added")
