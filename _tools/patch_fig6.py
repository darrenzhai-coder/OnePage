# -*- coding: utf-8 -*-
p = r"_tools\build_figures.py"
s = open(p, encoding="utf-8").read()
old = '''    y = row1_h + label_h
    for k, (fn, d, label) in enumerate(shots[1:]):
        im = Image.open(os.path.join(d, fn)).convert("RGB").resize((small_w, small_h), Image.LANCZOS)
        x = k * (small_w + gap)
        canvas.paste(im, (x, y))
        draw.text((x + 8, y + small_h + 8), label, fill="#2B2F36", font=fnt)'''
new = '''    y = row1_h + label_h
    for k, (fn, d, label) in enumerate(shots[1:]):
        raw = Image.open(os.path.join(d, fn)).convert("RGB")
        raw = raw.crop((250, 85, 1030, 705))          # keep only the app card
        ah = small_h
        aw = int(ah * raw.width / raw.height)
        im = raw.resize((aw, ah), Image.LANCZOS)
        x = k * (small_w + gap) + (small_w - aw) // 2
        canvas.paste(im, (x, y))
        draw.rectangle([x - 1, y - 1, x + aw, y + ah], outline="#E3E5E8", width=2)
        draw.text((k * (small_w + gap) + 8, y + small_h + 8), label, fill="#2B2F36", font=fnt)'''
assert old in s, "pattern not found"
open(p, "w", encoding="utf-8").write(s.replace(old, new))
print("patched fig6")
