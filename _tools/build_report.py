# -*- coding: utf-8 -*-
"""Build the course report DOCX with exact format requirements."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

import content1, content2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "交付物", "00-课程报告-寸页流年OnePage.docx")
FIGDIR = os.path.join(ROOT, "交付物", "figures")

SONG = "宋体"
INK = RGBColor(0x00, 0x00, 0x00)
GRAY = RGBColor(0x59, 0x59, 0x59)

FIG_W = {
    "fig1_mapping.png": 14.0,
    "fig2_persona.png": 14.0,
    "fig3_functions.png": 14.2,
    "fig4_ia.png": 14.2,
    "fig5_flow.png": 14.4,
    "fig6_prototype.png": 14.2,
}


# ---------------- low level helpers ----------------
def set_run(run, size, bold=False, color=INK, font=SONG):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    run.font.name = font
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.append(rFonts)
    rFonts.set(qn("w:ascii"), font)
    rFonts.set(qn("w:hAnsi"), font)
    rFonts.set(qn("w:eastAsia"), font)
    rFonts.set(qn("w:cs"), font)


def add_rich(p, text, size=12, bold=False, color=INK):
    """Split on **bold** markers."""
    parts = text.split("**")
    for i, seg in enumerate(parts):
        if not seg:
            continue
        r = p.add_run(seg)
        set_run(r, size, bold or (i % 2 == 1), color)


def body_para(doc, text, size=12, indent=True, before=0, after=0, align=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.line_spacing = Pt(20)
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    if align is not None:
        p.alignment = align
    if indent:
        pf.first_line_indent = Pt(size * 2)
        ind = p._p.get_or_add_pPr()
        el = ind.find(qn("w:ind"))
        if el is None:
            el = OxmlElement("w:ind")
            ind.append(el)
        el.set(qn("w:firstLineChars"), "200")
        el.set(qn("w:firstLine"), str(int(size * 2 * 20)))
    add_rich(p, text, size)
    return p


def heading(doc, text, level, author=None):
    p = doc.add_paragraph(style="Heading %d" % level)
    pf = p.paragraph_format
    pf.line_spacing = 1.5
    pf.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    pf.space_before = Pt(16 if level == 1 else 10)
    pf.space_after = Pt(8 if level == 1 else 6)
    pf.keep_with_next = True
    pf.first_line_indent = Pt(0)
    r = p.add_run(text)
    set_run(r, 15, bold=(level == 1))
    if author:
        ap = doc.add_paragraph()
        ap.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        apf = ap.paragraph_format
        apf.space_before = Pt(0)
        apf.space_after = Pt(6)
        apf.line_spacing = Pt(16)
        apf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        apf.keep_with_next = True
        ar = ap.add_run("（本章主笔：%s）" % author)
        set_run(ar, 9, color=GRAY)
    return p


def caption(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.space_before = Pt(6)
    pf.space_after = Pt(3)
    pf.line_spacing = Pt(16)
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.first_line_indent = Pt(0)
    pf.keep_with_next = True
    r = p.add_run(text)
    set_run(r, 10.5, bold=True)
    return p


def add_figure(doc, fname, cap):
    path = os.path.join(FIGDIR, fname)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.space_before = Pt(8)
    pf.space_after = Pt(0)
    pf.first_line_indent = Pt(0)
    pf.keep_with_next = True
    pf.line_spacing = 1.0
    p.add_run().add_picture(path, width=Cm(FIG_W.get(fname, 14.0)))
    c = doc.add_paragraph()
    c.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cpf = c.paragraph_format
    cpf.space_before = Pt(4)
    cpf.space_after = Pt(10)
    cpf.line_spacing = Pt(16)
    cpf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    cpf.first_line_indent = Pt(0)
    r = c.add_run(cap)
    set_run(r, 10.5)


def shade(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hexcolor)
    tcPr.append(shd)


def add_table(doc, cap, headers, rows, widths):
    caption(doc, cap)
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    hdr = t.rows[0]
    for i, h in enumerate(headers):
        cell = hdr.cells[i]
        cell.width = Cm(widths[i])
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pf = p.paragraph_format
        pf.space_before = Pt(2)
        pf.space_after = Pt(2)
        pf.line_spacing = Pt(15)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        r = p.add_run(h)
        set_run(r, 10.5, bold=True)
        shade(cell, "F2F2F2")
        tcPr = cell._tc.get_or_add_tcPr()
        va = OxmlElement("w:vAlign")
        va.set(qn("w:val"), "center")
        tcPr.append(va)
    for row in rows:
        cells = t.add_row().cells
        for i, val in enumerate(row):
            cells[i].width = Cm(widths[i])
            p = cells[i].paragraphs[0]
            pf = p.paragraph_format
            pf.space_before = Pt(2)
            pf.space_after = Pt(2)
            pf.line_spacing = Pt(15)
            pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            if i == 0:
                p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            add_rich(p, str(val), 10.5)
            tcPr = cells[i]._tc.get_or_add_tcPr()
            va = OxmlElement("w:vAlign")
            va.set(qn("w:val"), "center")
            tcPr.append(va)
    # repeat header row + keep rows intact
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    trPr.append(th)
    for row in t.rows:
        rp = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        rp.append(cs)
    # keep the whole table on one page unless it is very long
    if len(t.rows) <= 10:
        for row in t.rows[:-1]:
            for cell in row.cells:
                for par in cell.paragraphs:
                    par.paragraph_format.keep_with_next = True
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(0)
    spacer.paragraph_format.space_after = Pt(6)
    spacer.paragraph_format.line_spacing = Pt(6)
    spacer.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    return t


def add_field(paragraph, instr):
    r = paragraph.add_run()
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), instr)
    rr = OxmlElement("w:r")
    tt = OxmlElement("w:t")
    tt.text = "1"
    rr.append(tt)
    fld.append(rr)
    r._r.addnext(fld)


def add_page_number_footer(section):
    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("— ")
    set_run(r, 9)
    add_field(p, "PAGE")
    r2 = p.add_run(" —")
    set_run(r2, 9)
    for run in p.runs:
        set_run(run, 9)


# ---------------- cover ----------------
def build_cover(doc, M):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.space_before = Pt(150)
    pf.space_after = Pt(40)
    pf.line_spacing = 1.0
    r = p.add_run("互联网创新与创业课程报告")
    set_run(r, 32, bold=True)

    rows = [
        ("作业题目", M["work"]),
        ("小组名称", M["group"]),
        ("小组组长", M["leader"]),
        ("小组成员", None),
        ("指导教师", M["teacher"]),
        ("完成日期", M["date"]),
    ]
    t = doc.add_table(rows=len(rows) + 2, cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.style = "Table Grid"
    widths = [Cm(4.2), Cm(10.4)]
    values = {
        "作业题目": M["work"],
        "小组名称": M["group"],
        "小组组长": M["leader"],
        "小组成员": None,
        "指导教师": M["teacher"],
        "完成日期": M["date"],
    }
    members = ["", "", ""]
    order = ["作业题目", "小组名称", "小组组长", "小组成员", "指导教师", "完成日期"]
    idx = 0
    for i, key in enumerate(order):
        row = t.rows[idx]
        for ci, w in enumerate(widths):
            row.cells[ci].width = w
        c0 = row.cells[0]
        p0 = c0.paragraphs[0]
        p0.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r0 = p0.add_run(key)
        set_run(r0, 12)
        c1 = row.cells[1]
        p1 = c1.paragraphs[0]
        if key == "小组成员":
            p1.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r1 = p1.add_run(members[0])
            set_run(r1, 12)
            for m in members[1:]:
                idx += 1
                rr = t.rows[idx]
                for ci, w in enumerate(widths):
                    rr.cells[ci].width = w
                pp = rr.cells[1].paragraphs[0]
                pp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                rn = pp.add_run(m)
                set_run(rn, 12)
            # merge label cells of the 4 rows
            merged = c0.merge(t.rows[idx].cells[0])
            merged.text = ""
            pm = merged.paragraphs[0]
            pm.alignment = WD_ALIGN_PARAGRAPH.CENTER
            rm = pm.add_run(key)
            set_run(rm, 12)
            va = OxmlElement("w:vAlign")
            va.set(qn("w:val"), "center")
            merged._tc.get_or_add_tcPr().append(va)
        else:
            p1.alignment = WD_ALIGN_PARAGRAPH.CENTER
            add_rich(p1, str(values[key]), 12)
        idx += 1
    # row heights
    for row in t.rows:
        trPr = row._tr.get_or_add_trPr()
        h = OxmlElement("w:trHeight")
        h.set(qn("w:val"), "700")
        trPr.append(h)
    doc.add_page_break()


def build_toc(doc):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(8)
    r = p.add_run("目　　录")
    set_run(r, 15, bold=True)

    p = doc.add_paragraph()
    p.paragraph_format.first_line_indent = Pt(0)
    run = p.add_run()
    fldChar = OxmlElement("w:fldChar")
    fldChar.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = ' TOC \\o "1-2" \\h \\z \\u '
    sep = OxmlElement("w:fldChar")
    sep.set(qn("w:fldCharType"), "separate")
    txt = OxmlElement("w:t")
    txt.text = "（目录将在打开文档时自动更新）"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(fldChar)
    run._r.append(instr)
    run._r.append(sep)
    run._r.append(txt)
    run._r.append(end)
    set_run(run, 12)
    doc.add_page_break()


def main():
    doc = Document()

    # base settings
    st = doc.styles["Normal"]
    st.font.name = SONG
    st.font.size = Pt(12)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), SONG)
    st.paragraph_format.line_spacing = Pt(20)
    st.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY

    for lv in (1, 2):
        hs = doc.styles["Heading %d" % lv]
        hs.font.name = SONG
        hs.font.size = Pt(15)
        hs.font.bold = lv == 1
        hs.font.color.rgb = INK
        rPr = hs.element.get_or_add_rPr()
        rFonts = rPr.find(qn("w:rFonts"))
        if rFonts is None:
            rFonts = OxmlElement("w:rFonts")
            rPr.append(rFonts)
        for a in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
            rFonts.set(qn(a), SONG)

    sec = doc.sections[0]
    sec.page_width = Cm(21.0)
    sec.page_height = Cm(29.7)
    sec.top_margin = Cm(2.54)
    sec.bottom_margin = Cm(2.54)
    sec.left_margin = Cm(3.175)
    sec.right_margin = Cm(3.175)
    sec.header_distance = Cm(1.5)
    sec.footer_distance = Cm(1.75)
    sec.different_first_page_header_footer = True
    add_page_number_footer(sec)

    M = content1.META
    build_cover(doc, M)
    build_toc(doc)

    # ---- 题目 ----
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    pf = p.paragraph_format
    pf.first_line_indent = Pt(0)
    pf.line_spacing = 1.5
    pPr = p._p.get_or_add_pPr()
    sp = OxmlElement("w:spacing")
    sp.set(qn("w:beforeAutospacing"), "1")
    sp.set(qn("w:afterAutospacing"), "1")
    pPr.append(sp)
    r = p.add_run(M["title"])
    set_run(r, 18, bold=True)

    blocks = list(content1.BLOCKS) + list(content2.BLOCKS)
    for b in blocks:
        kind = b[0]
        if kind == "h1":
            heading(doc, b[1], 1, b[2])
        elif kind == "h2":
            heading(doc, b[1], 2)
        elif kind == "p":
            body_para(doc, b[1])
        elif kind == "fig":
            add_figure(doc, b[1], b[2])
        elif kind == "table":
            add_table(doc, b[1], b[2], b[3], b[4])
        elif kind == "ref":
            p = doc.add_paragraph()
            pf = p.paragraph_format
            pf.line_spacing = Pt(18)
            pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
            pf.space_before = Pt(0)
            pf.space_after = Pt(2)
            pf.left_indent = Pt(24)
            pf.first_line_indent = Pt(-24)
            r = p.add_run(b[1])
            set_run(r, 10.5)
        else:
            raise ValueError(kind)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    doc.save(OUT)
    print("saved", OUT, os.path.getsize(OUT), "bytes")
    words = sum(len(str(x)) for x in [b for b in blocks])
    print("blocks:", len(blocks))


if __name__ == "__main__":
    main()
