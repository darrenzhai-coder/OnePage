# -*- coding: utf-8 -*-
"""Find the bottom of the timeline content (excluding the left sidebar)."""
from PIL import Image
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
img = Image.open(os.path.join(ROOT, "artifacts", "phase5", "a3", "bars-light-fixed.png")).convert("L")
w, h = img.size
px = img.load()
last = 0
for y in range(200, 1200, 2):
    dark = 0
    for x in range(330, 2500, 6):
        if px[x, y] < 240:
            dark += 1
    if dark > 6:
        last = y
        print(y, dark)
print("bottom of timeline content:", last)
