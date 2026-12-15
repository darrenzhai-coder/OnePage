# -*- coding: utf-8 -*-
"""Render the deck to PNG slides via PowerPoint COM for visual QA."""
import os, sys, shutil, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QA = os.path.join(ROOT, "_qa")
SLIDES_DIR = os.path.join(QA, "slides")
os.makedirs(SLIDES_DIR, exist_ok=True)
for f in glob.glob(os.path.join(SLIDES_DIR, "*.png")):
    os.remove(f)

src = os.path.join(ROOT, "交付物", "02-商业计划PPT-寸页流年OnePage.pptx")
tmp = os.path.join(QA, "deck.pptx")
shutil.copyfile(src, tmp)

import win32com.client as win32

ppt = win32.Dispatch("PowerPoint.Application")
pres = None
try:
    pres = ppt.Presentations.Open(tmp, ReadOnly=True, WithWindow=False)
    pres.Export(SLIDES_DIR, "PNG", 1600, 900)
    print("slides:", pres.Slides.Count)
finally:
    if pres is not None:
        pres.Close()
    ppt.Quit()

files = sorted(glob.glob(os.path.join(SLIDES_DIR, "*.png")))
for f in files:
    print(os.path.basename(f), os.path.getsize(f))
print("total", len(files))
