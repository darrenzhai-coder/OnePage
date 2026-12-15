# -*- coding: utf-8 -*-
"""Update the report's TOC/fields in Word, compress TOC, export PDF, render pages."""
import os, shutil, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QA = os.path.join(ROOT, "_qa")
os.makedirs(QA, exist_ok=True)
SRC = os.path.join(ROOT, "交付物", "00-课程报告-寸页流年OnePage.docx")
TMP = os.path.join(QA, "report.docx")
PDF = os.path.join(QA, "report.pdf")
PAGES = os.path.join(QA, "pages")
os.makedirs(PAGES, exist_ok=True)
for f in glob.glob(os.path.join(PAGES, "*.png")):
    os.remove(f)

shutil.copyfile(SRC, TMP)

import win32com.client as win32

word = win32.Dispatch("Word.Application")
word.Visible = False
word.DisplayAlerts = False
doc = None
try:
    doc = word.Documents.Open(TMP, ReadOnly=False, AddToRecentFiles=False)
    doc.TablesOfContents(1).Update()
    doc.Fields.Update()
    doc.Repaginate()

    toc = doc.TablesOfContents(1)
    toc.Range.ParagraphFormat.SpaceBefore = 0
    toc.Range.ParagraphFormat.SpaceAfter = 0
    toc.Range.ParagraphFormat.LineSpacingRule = 0
    toc.Range.ParagraphFormat.LineSpacingRule = 0          # single
    toc.Range.Font.Size = 9
    toc.Range.Font.Name = "宋体"
    toc.Range.ParagraphFormat.LineSpacingRule = 4          # wdLineSpaceExactly
    toc.Range.ParagraphFormat.LineSpacing = 10.5
    doc.Range(0, 0)  # no-op
    # East-Asian font for the TOC range
    toc.Range.Font.NameFarEast = "宋体"
    doc.Fields.Update()
    doc.Repaginate()

    pages = doc.ComputeStatistics(2)
    words = doc.ComputeStatistics(0)
    chars = doc.ComputeStatistics(3)
    print("pages:", pages, "words:", words, "chars:", chars)
    doc.Save()
    doc.ExportAsFixedFormat(PDF, 17)
finally:
    if doc is not None:
        doc.Close(SaveChanges=False)
    word.Quit()

shutil.copyfile(TMP, SRC)
print("deliverable updated:", os.path.getsize(SRC), "bytes")

import pymupdf
d = pymupdf.open(PDF)
print("pdf pages:", d.page_count)
for i, page in enumerate(d):
    pix = page.get_pixmap(dpi=110)
    pix.save(os.path.join(PAGES, "p%02d.png" % (i + 1)))
print("rendered", len(glob.glob(os.path.join(PAGES, "*.png"))), "page images")
