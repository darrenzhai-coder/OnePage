# -*- coding: utf-8 -*-
"""Build the business-plan deck: brand header on every slide, image-led, light on text."""
import os, sys, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from slides_v2 import META, SLIDES

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.oxml.ns import qn
from lxml import etree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "交付物")
ASSETS = os.path.join(OUT_DIR, "deck_assets")
os.makedirs(ASSETS, exist_ok=True)

INK = RGBColor(0x23, 0x27, 0x2E)
GRAY = RGBColor(0x6B, 0x72, 0x80)
MUTED = RGBColor(0x9C, 0xA3, 0xAF)
ACC = RGBColor(0xC0, 0x76, 0x2A)
ACC_DK = RGBColor(0x8A, 0x4F, 0x18)
ACC_SOFT = RGBColor(0xFB, 0xF1, 0xE5)
CARD = RGBColor(0xF7, 0xF8, 0xF9)
LINE = RGBColor(0xE5, 0xE7, 0xEB)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
FONT = "微软雅黑"

EMU_IN = 914400
SW, SH = 13.333, 7.5
M = 0.85
CW = SW - 2 * M


def prep_assets():
    a = ASSETS
    shutil.copy(os.path.join(ROOT, "app-skeleton", "public", "logo.png"), os.path.join(a, "logo.png"))
    shutil.copy(os.path.join(ROOT, "artifacts", "phase5", "a3", "bars-light-fixed.png"),
                os.path.join(a, "deck_gantt.png"))
    shutil.copy(os.path.join(OUT_DIR, "figures", "fig3_functions.png"),
                os.path.join(a, "deck_functions.png"))
    from PIL import Image
    for src, dst in [
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step2-timetable.png"), "deck_timetable.png"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step4-ai.png"), "deck_ai.png"),
        (os.path.join(ROOT, "evidence", "onboarding-b1v", "v2-step3-tasks.png"), "deck_tasks.png"),
    ]:
        Image.open(src).convert("RGB").crop((250, 85, 1030, 705)).save(os.path.join(a, dst))


def setfont(run, size, color=INK, bold=False, name=FONT):
    f = run.font
    f.size = Pt(size)
    f.bold = bold
    f.color.rgb = color
    f.name = name
    try:
        from pptx.enum.lang import MSO_LANGUAGE_ID
        f.language_id = MSO_LANGUAGE_ID.CHINESE_PEOPLE_REPUBLIC
    except Exception:
        pass
    rPr = run._r.get_or_add_rPr()
    for tag in ("a:ea", "a:cs"):
        el = rPr.find(qn(tag))
        if el is None:
            el = etree.SubElement(rPr, qn(tag))
        el.set("typeface", name)


def tb(slide, x, y, w, h, anchor=MSO_ANCHOR.TOP, wrap=True):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = wrap
    tf.vertical_anchor = anchor
    for a in ("margin_left", "margin_right", "margin_top", "margin_bottom"):
        setattr(tf, a, 0)
    return tf


def para(tf, text, size, color=INK, bold=False, align=PP_ALIGN.LEFT,
         before=0, after=0, line=1.25, first=False):
    p = tf.paragraphs[0] if first else tf.add_paragraph()
    p.alignment = align
    p.space_before = Pt(before)
    p.space_after = Pt(after)
    p.line_spacing = line
    r = p.add_run()
    r.text = text
    setfont(r, size, color, bold)
    return p


def rect(slide, x, y, w, h, fill=None, line=None, radius=0.06,
         shape=MSO_SHAPE.ROUNDED_RECTANGLE, lw=1.0):
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        s.adjustments[0] = radius
    if fill is None:
        s.fill.background()
    else:
        s.fill.solid()
        s.fill.fore_color.rgb = fill
    if line is None:
        s.line.fill.background()
    else:
        s.line.color.rgb = line
        s.line.width = Pt(lw)
    s.shadow.inherit = False
    tf = s.text_frame
    tf.margin_left = Inches(0.14)
    tf.margin_right = Inches(0.14)
    tf.margin_top = Inches(0.06)
    tf.margin_bottom = Inches(0.06)
    tf.word_wrap = True
    return s


def hline(slide, x, y, w, color=LINE, lw=0.9):
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x), Inches(y),
                                   Inches(x + w), Inches(y))
    c.line.color.rgb = color
    c.line.width = Pt(lw)


def new_slide(prs, dark=False):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg = s.background.fill
    bg.solid()
    bg.fore_color.rgb = INK if dark else WHITE
    return s


def brand(s, dark=False):
    """Logo + product name, always top-left."""
    s.shapes.add_picture(os.path.join(ASSETS, "logo.png"), Inches(M), Inches(0.26),
                         Inches(0.34), Inches(0.34))
    tf = tb(s, M + 0.44, 0.31, 3.2, 0.26)
    para(tf, "寸页流年 · OnePage", 10.5, WHITE if dark else INK, True, first=True, line=1.0)


def head(s, kicker, title, lead=None, dark=False):
    tf = tb(s, M, 0.80, CW, 0.26)
    para(tf, kicker, 10.5, ACC, True, first=True, line=1.0)
    tf = tb(s, M, 1.08, CW, 0.62)
    para(tf, title, 27, WHITE if dark else INK, True, first=True, line=1.15)
    if lead:
        tf = tb(s, M, 1.72, CW - 0.3, 0.36)
        para(tf, lead, 13, RGBColor(0xC9, 0xCD, 0xD3) if dark else MUTED, first=True, line=1.2)


def foot(s, no, total, dark=False):
    hline(s, M, 6.98, CW, WHITE if dark else LINE)
    tf = tb(s, M, 7.07, 8.0, 0.24)
    para(tf, "互联网创新与创业 · 课程汇报", 8.5, RGBColor(0x88, 0x8E, 0x99), first=True, line=1.0)
    tf = tb(s, SW - M - 1.2, 7.05, 1.2, 0.26)
    para(tf, "%02d / %02d" % (no, total), 9, RGBColor(0x88, 0x8E, 0x99), False,
         PP_ALIGN.RIGHT, first=True, line=1.0)


def srcline(s, text):
    if not text:
        return
    tf = tb(s, M, 6.66, CW - 0.2, 0.24)
    para(tf, text, 7.5, MUTED, first=True, line=1.0)


def chip(s, x, y, w, h, text, size=10, fill=CARD, color=INK, bold=False):
    sh = rect(s, x, y, w, h, fill=fill, line=None, radius=0.5)
    tf = sh.text_frame
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para(tf, text, size, color, bold, PP_ALIGN.CENTER, first=True, line=1.0)
    return sh


# ===================== slides =====================
def s_cover(prs, sl, total):
    s = new_slide(prs)
    rect(s, 0, 0, 0.14, SH, fill=ACC, line=None, shape=MSO_SHAPE.RECTANGLE)
    brand(s)

    tf = tb(s, 1.15, 1.42, 5.6, 0.3)
    para(tf, META["course"], 11, ACC, True, first=True, line=1.0)
    tf = tb(s, 1.15, 1.74, 5.9, 0.8)
    para(tf, "寸页流年 · OnePage", 36, INK, True, first=True, line=1.1)
    tf = tb(s, 1.15, 2.72, 5.3, 0.9)
    para(tf, META["tagline"], 15, GRAY, first=True, line=1.5)
    hline(s, 1.15, 3.98, 2.4, ACC, 2.0)
    tf = tb(s, 1.15, 4.18, 5.4, 1.0)
    para(tf, "汇报小组　%s" % META["group"], 11, INK, True, first=True, line=1.6)
    para(tf, "小组成员　%s" % META["members"], 11, GRAY, line=1.6)
    para(tf, "时间　2026 年 11 月　｜　10 分钟 + 答辩", 11, GRAY, line=1.6)

    img = os.path.join(ASSETS, "deck_gantt.png")
    w, h = 5.6, 3.5
    x, y = 6.85, 1.35
    rect(s, x - 0.06, y - 0.06, w + 0.12, h + 0.12, fill=None, line=LINE, radius=0.02)
    s.shapes.add_picture(img, Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb(s, x, y + h + 0.12, w, 0.24)
    para(tf, "工作台 · 甘特时间轴（真实运行截图）", 8.5, MUTED, first=True, line=1.0)

    stats = [("487", "条自动化用例"), ("25.9 MB", "安装包"), ("0.62 s", "冷启动"), ("4 人 × 4 周", "从选题到可安装")]
    for i, (v, k) in enumerate(stats):
        x = 1.15 + i * 2.9
        tf = tb(s, x, 5.72, 2.4, 0.34)
        para(tf, v, 16, ACC, True, first=True, line=1.0)
        tf = tb(s, x, 6.1, 2.5, 0.26)
        para(tf, k, 8.8, MUTED, first=True, line=1.0)


def s_team(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    n = len(sl["members"])
    gap = 0.14
    w = (CW - gap * (n - 1)) / n
    for i, (code, role_cn, role_en, desc) in enumerate(sl["members"]):
        x = M + i * (w + gap)
        rect(s, x, 2.26, w, 2.66, fill=CARD, line=None, radius=0.06)
        pic = os.path.join(ASSETS, "avatar_%s.png" % code)
        if not os.path.exists(pic):
            pic = os.path.join(ASSETS, "avatar_jcy.png")
        s.shapes.add_picture(pic, Inches(x + (w - 0.96) / 2), Inches(2.42),
                             Inches(0.96), Inches(0.96))
        tf = tb(s, x + 0.08, 3.50, w - 0.16, 0.30)
        para(tf, code, 13.5, INK, True, PP_ALIGN.CENTER, first=True, line=1.0)
        tf = tb(s, x + 0.10, 3.86, w - 0.20, 0.28)
        para(tf, role_cn, 9.4, ACC, True, PP_ALIGN.CENTER, first=True, line=1.05)
        tf = tb(s, x + 0.10, 4.10, w - 0.20, 0.22)
        para(tf, role_en, 6.8, MUTED, False, PP_ALIGN.CENTER, first=True, line=1.0)
        tf = tb(s, x + 0.12, 4.34, w - 0.24, 0.50)
        para(tf, desc, 7.8, GRAY, False, PP_ALIGN.CENTER, first=True, line=1.28)

    y = 5.10
    tf = tb(s, M, y, 2.2, 0.26)
    para(tf, "协作机制", 10, MUTED, True, first=True, line=1.0)
    for i, t in enumerate(sl["tri"]):
        chip(s, M + i * 3.9, y + 0.30, 3.66, 0.4, t, 9.5, ACC_SOFT, ACC_DK, True)

    tf = tb(s, M, 6.02, 6.4, 0.26)
    para(tf, "四周里程碑", 10, MUTED, True, first=True, line=1.0)
    ms = [("W1", "契约 · 外壳 · 数据层"), ("W2", "甘特 · 任务 · 课表 · AI"),
          ("W3", "摄入 · 统计 · 首次出包"), ("W4", "整合 · 安装包 · 答辩")]
    for i, (w_, d) in enumerate(ms):
        x = M + i * 2.92
        chip(s, x, 6.28, 0.62, 0.28, w_, 8.5, CARD, GRAY, True)
        tf = tb(s, x + 0.70, 6.29, 2.1, 0.26)
        para(tf, d, 8.5, GRAY, first=True, line=1.0)


def s_agenda(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w, gap = 2.18, 0.19
    for i, (no, t, sub) in enumerate(sl["items"]):
        x = M + i * (w + gap)
        rect(s, x, 2.55, w, 1.75, fill=CARD, line=None, radius=0.07)
        tf = tb(s, x + 0.22, 2.72, 1.0, 0.3)
        para(tf, no, 13, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 3.1, w - 0.4, 0.5)
        para(tf, t, 13.5, INK, True, first=True, line=1.1)
        tf = tb(s, x + 0.22, 3.84, w - 0.4, 0.3)
        para(tf, sub, 9.5, MUTED, first=True, line=1.0)


def s_pain(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w, g = 3.62, 0.33
    for i, (tag, q) in enumerate(sl["quotes"]):
        x = M + i * (w + g)
        rect(s, x, 2.32, w, 2.1, fill=WHITE, line=LINE, radius=0.05)
        rect(s, x, 2.32, 0.05, 2.1, fill=ACC, line=None, shape=MSO_SHAPE.RECTANGLE)
        tf = tb(s, x + 0.3, 2.5, w - 0.45, 0.26)
        para(tf, tag, 9.5, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 0.3, 2.8, w - 0.52, 1.5)
        para(tf, q, 11.5, INK, first=True, line=1.55)

    for i, (big, lab) in enumerate(sl.get("chips") or []):
        x = M + i * (w + g)
        tf = tb(s, x, 4.26, 1.2, 0.44)
        para(tf, big, 20, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 1.06, 4.36, 2.3, 0.3)
        para(tf, lab, 9.5, GRAY, first=True, line=1.0)

    rect(s, M, 5.3, CW, 0.85, fill=ACC_SOFT, line=None, radius=0.06)
    tf = tb(s, M + 0.32, 5.48, CW - 0.6, 0.5)
    para(tf, sl["bottom"], 13, ACC_DK, True, first=True, line=1.15)


def s_window(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w = 3.62
    for i, (v, k, d) in enumerate(sl["stats"]):
        x = M + i * (w + 0.33)
        tf = tb(s, x, 2.62, w, 0.62)
        para(tf, v, 28, ACC, True, first=True, line=1.05)
        tf = tb(s, x, 3.36, w, 0.32)
        para(tf, k, 12, INK, True, first=True, line=1.1)
        tf = tb(s, x, 3.78, w - 0.15, 0.7)
        para(tf, d, 9.8, GRAY, first=True, line=1.35)
        if i:
            c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x - 0.17), Inches(2.66),
                                       Inches(x - 0.17), Inches(4.3))
            c.line.color.rgb = LINE
            c.line.width = Pt(1.0)

    rect(s, M, 5.15, CW, 0.9, fill=CARD, line=None, radius=0.06)
    tf = tb(s, M + 0.32, 5.35, CW - 0.6, 0.5)
    para(tf, sl["bottom"], 12.5, INK, True, first=True, line=1.15)


def s_funnel(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    widths = [5.8, 4.8, 3.8]
    ys = [2.35, 3.28, 4.21]
    for i, ((label, val, desc), w, y) in enumerate(zip(sl["tiers"], widths, ys)):
        rect(s, M, y, w, 0.82, fill=ACC if i == 2 else CARD, line=None, radius=0.07)
        colr = WHITE if i == 2 else INK
        tf = tb(s, M + 0.28, y + 0.1, w - 0.5, 0.24)
        para(tf, label, 9, WHITE if i == 2 else MUTED, True, first=True, line=1.0)
        tf = tb(s, M + 0.28, y + 0.38, 1.9, 0.36)
        para(tf, val, 17 if len(val) <= 8 else 12.5, colr, True, first=True, line=1.0)
        tf = tb(s, M + 2.2, y + 0.44, w - 2.45, 0.4)
        para(tf, desc, 8.5, WHITE if i == 2 else GRAY, first=True, line=1.1)

    x2 = 7.1
    tf = tb(s, x2, 2.32, 5.2, 0.26)
    para(tf, "谁在为「时间」付钱", 10.5, MUTED, True, first=True, line=1.0)
    for i, (a, b, c) in enumerate(sl["seg"]):
        y = 2.66 + i * 1.06
        rect(s, x2, y, 5.3, 0.94, fill=WHITE, line=LINE, radius=0.05)
        tf = tb(s, x2 + 0.26, y + 0.13, 1.0, 0.26)
        para(tf, a, 10.5, ACC, True, first=True, line=1.0)
        tf = tb(s, x2 + 1.24, y + 0.12, 3.8, 0.26)
        para(tf, b, 10.5, INK, True, first=True, line=1.0)
        tf = tb(s, x2 + 1.24, y + 0.5, 3.9, 0.3)
        para(tf, c, 9, GRAY, first=True, line=1.0)

    tf = tb(s, M, 5.22, 6.0, 0.4)
    para(tf, "保守口径：只算「有电脑、要自己管任务」的本科生。", 9.5, GRAY, first=True, line=1.2)
    tf = tb(s, M, 6.05, CW, 0.26)
    para(tf, sl["foot"], 8, MUTED, first=True, line=1.1)


def s_matrix(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    x0, y0, x1, y1 = 2.15, 2.3, 7.9, 5.55
    rect(s, x0, y0, x1 - x0, y1 - y0, fill=CARD, line=None, radius=0, shape=MSO_SHAPE.RECTANGLE)
    c = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches((x0 + x1) / 2), Inches(y0),
                               Inches((x0 + x1) / 2), Inches(y1))
    c.line.color.rgb = RGBColor(0xDD, 0xE0, 0xE3)
    c.line.width = Pt(0.9)
    hline(s, x0, (y0 + y1) / 2, x1 - x0, RGBColor(0xDD, 0xE0, 0xE3))

    for t, qx, qy, al in [("通用 · 单点", x0 + 0.14, y1 - 0.3, PP_ALIGN.LEFT),
                          ("通用 · 全局", x1 - 1.5, y1 - 0.3, PP_ALIGN.RIGHT),
                          ("懂校园 · 单点", x0 + 0.14, y0 + 0.1, PP_ALIGN.LEFT),
                          ("懂校园 · 全局", x1 - 1.5, y0 + 0.1, PP_ALIGN.RIGHT)]:
        tf = tb(s, qx, qy, 1.4, 0.22)
        para(tf, t, 8, RGBColor(0xB0, 0xB5, 0xBC), False, al, first=True, line=1.0)

    tf = tb(s, x0, y1 + 0.1, x1 - x0, 0.24)
    para(tf, sl["xlabel"], 8.5, MUTED, False, PP_ALIGN.CENTER, first=True, line=1.0)
    lab = tb(s, -0.05, 3.55, 3.2, 0.24)
    para(lab, sl["ylabel"], 8.5, MUTED, False, PP_ALIGN.CENTER, first=True, line=1.0)
    lab._parent.rotation = 270

    for name, px, py, side in sl["points"]:
        cx = x0 + (x1 - x0) * px / 100.0
        cy = y1 - (y1 - y0) * py / 100.0
        hi = name == sl["highlight"]
        d = 0.18 if hi else 0.12
        dot = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(cx - d / 2), Inches(cy - d / 2), Inches(d), Inches(d))
        dot.fill.solid()
        dot.fill.fore_color.rgb = ACC if hi else RGBColor(0xB4, 0xB9, 0xC0)
        dot.line.color.rgb = WHITE
        dot.line.width = Pt(1.1)
        dot.shadow.inherit = False
        offs = {"r": (d / 2 + 0.07, -0.13, PP_ALIGN.LEFT), "l": (-1.5, -0.13, PP_ALIGN.RIGHT),
                "b": (-0.5, d / 2 + 0.02, PP_ALIGN.LEFT), "t": (-0.5, -d / 2 - 0.28, PP_ALIGN.LEFT)}[side]
        tf = tb(s, cx + offs[0], cy + offs[1], 1.4, 0.24)
        para(tf, name, 10 if hi else 9.2, ACC if hi else GRAY, hi, offs[2], first=True, line=1.0)

    x2 = 8.4
    tf = tb(s, x2, 2.3, 4.1, 0.28)
    para(tf, "为什么这块一直没人做", 11.5, INK, True, first=True, line=1.0)
    notes = [("教务 App", "懂校园，但只通知不承接"),
             ("清单工具", "功能全，但不懂学期与周次"),
             ("Excel / 纸质", "能记，但看不到冲突")]
    for i, (a, b) in enumerate(notes):
        y = 2.72 + i * 0.95
        hline(s, x2, y, 3.95, LINE, 0.9)
        tf = tb(s, x2, y + 0.12, 3.9, 0.26)
        para(tf, a, 9.8, GRAY, True, first=True, line=1.0)
        tf = tb(s, x2, y + 0.44, 3.9, 0.36)
        para(tf, b, 10, INK, first=True, line=1.2)

    rect(s, M, 6.05, CW, 0.66, fill=ACC_SOFT, line=None, radius=0.06)
    tf = tb(s, M + 0.32, 6.19, CW - 0.6, 0.4)
    para(tf, sl["bottom"], 12.5, ACC_DK, True, first=True, line=1.1)


def s_pillars(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    cw, ch = 2.72, 1.12
    for i, (no, t, d) in enumerate(sl["pillars"]):
        r, c = divmod(i, 2)
        x = M + c * (cw + 0.14)
        y = 2.3 + r * (ch + 0.14)
        rect(s, x, y, cw, ch, fill=CARD, line=None, radius=0.06)
        tf = tb(s, x + 0.18, y + 0.12, 0.5, 0.24)
        para(tf, no, 9.5, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 0.18, y + 0.38, cw - 0.34, 0.26)
        para(tf, t, 11, INK, True, first=True, line=1.0)
        tf = tb(s, x + 0.18, y + 0.68, cw - 0.34, 0.4)
        para(tf, d, 8.6, GRAY, first=True, line=1.2)

    img = os.path.join(ASSETS, "deck_functions.png")
    iw = 6.0
    ih = iw * 963.0 / 1728.0
    s.shapes.add_picture(img, Inches(6.45), Inches(2.3), Inches(iw), Inches(ih))

    tf = tb(s, M, 5.06, 5.6, 0.24)
    para(tf, "主动砍掉的三件事", 10, MUTED, True, first=True, line=1.0)
    for i, (a, comp) in enumerate(sl["cuts"]):
        x = M + i * 1.86
        tf = tb(s, x, 5.36, 1.8, 0.24)
        para(tf, a, 9.5, INK, True, first=True, line=1.0)
        tf = tb(s, x, 5.64, 1.8, 0.4)
        para(tf, comp, 8.5, GRAY, first=True, line=1.15)


def s_product(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    img = os.path.join(ASSETS, "deck_gantt.png")
    w = 7.3
    h = w / 1.6
    y = 2.3
    rect(s, M - 0.05, y - 0.05, w + 0.1, h + 0.1, fill=None, line=LINE, radius=0.03)
    s.shapes.add_picture(img, Inches(M), Inches(y), Inches(w), Inches(h))
    x2 = M + w + 0.38
    for i, (a, b) in enumerate(sl["callouts"]):
        yy = y + i * 1.34
        tf = tb(s, x2, yy, 3.5, 0.26)
        para(tf, a, 11, ACC, True, first=True, line=1.0)
        tf = tb(s, x2, yy + 0.3, 3.45, 0.7)
        para(tf, b, 9.8, GRAY, first=True, line=1.35)
    tf = tb(s, x2, y + 4.1, 3.5, 0.7)
    para(tf, sl["bottom"], 9, INK, True, first=True, line=1.3)


def s_shots(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w = 3.86
    h = w / 1.6
    for i, (fn, cap) in enumerate(sl["shots"]):
        x = M + i * (w + 0.21)
        rect(s, x - 0.04, 2.28, w + 0.08, h + 0.08, fill=None, line=LINE, radius=0.03)
        s.shapes.add_picture(os.path.join(ASSETS, fn), Inches(x), Inches(2.32), Inches(w), Inches(h))
        tf = tb(s, x, 2.32 + h + 0.12, w, 0.26)
        para(tf, cap, 9.5, INK, True, first=True, line=1.0)
    rect(s, M, 5.86, CW, 0.72, fill=ACC_SOFT, line=None, radius=0.06)
    tf = tb(s, M + 0.32, 6.0, CW - 0.6, 0.45)
    para(tf, sl["bottom"], 12, ACC_DK, True, first=True, line=1.1)


def s_demo(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w, g = 3.62, 0.33
    for i, (t, h_, d) in enumerate(sl["steps"]):
        x = M + i * (w + g)
        rect(s, x, 2.3, w, 1.72, fill=CARD, line=None, radius=0.06)
        chip(s, x + 0.24, 2.46, 0.98, 0.3, t, 9, WHITE, ACC)
        tf = tb(s, x + 0.24, 2.9, w - 0.46, 0.4)
        para(tf, h_, 13, INK, True, first=True, line=1.1)
        tf = tb(s, x + 0.24, 3.34, w - 0.46, 0.55)
        para(tf, d, 9.8, GRAY, first=True, line=1.3)
        if i < 2:
            tf = tb(s, x + w + 0.02, 3.05, 0.3, 0.26)
            para(tf, "→", 14, MUTED, False, PP_ALIGN.CENTER, first=True, line=1.0)
    tf = tb(s, M, 4.24, 8.4, 0.5)
    para(tf, sl["fallback"], 9.5, GRAY, first=True, line=1.3)
    rect(s, M, 5.35, CW, 0.85, fill=ACC_SOFT, line=None, radius=0.06)
    tf = tb(s, M + 0.32, 5.53, CW - 0.6, 0.5)
    para(tf, sl["bottom"], 13, ACC_DK, True, first=True, line=1.15)


def s_canvas(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w = 3.62
    for i, (a, b) in enumerate(sl["cells"]):
        x = M + i * (w + 0.33)
        rect(s, x, 2.3, w, 1.34, fill=CARD, line=None, radius=0.06)
        tf = tb(s, x + 0.22, 2.44, w - 0.4, 0.26)
        para(tf, a, 9.5, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 2.74, w - 0.42, 0.8)
        para(tf, b, 9.8, INK, first=True, line=1.3)

    tf = tb(s, M, 3.9, 3.0, 0.26)
    para(tf, "定价（学生价）", 9.5, MUTED, True, first=True, line=1.0)
    for i, (a, b_, c) in enumerate(sl["pricing"]):
        x = M + i * (w + 0.33)
        rect(s, x, 4.16, w, 1.12, fill=WHITE, line=LINE, radius=0.06)
        tf = tb(s, x + 0.22, 4.28, w - 0.4, 0.24)
        para(tf, a, 9, GRAY, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 4.56, w - 0.4, 0.3)
        para(tf, b_, 13, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 4.94, w - 0.4, 0.26)
        para(tf, c, 8, GRAY, first=True, line=1.0)

    rect(s, M, 5.62, CW, 0.72, fill=ACC_SOFT, line=None, radius=0.06)
    tf = tb(s, M + 0.32, 5.77, CW - 0.6, 0.45)
    para(tf, sl["bottom"], 11.5, ACC_DK, True, first=True, line=1.1)


def s_growth(prs, sl, total):
    s = new_slide(prs)
    brand(s)
    head(s, sl["kicker"], sl["title"], sl["lead"])
    w, g = 3.62, 0.33
    for i, (a, b_, c) in enumerate(sl["steps"]):
        x = M + i * (w + g)
        rect(s, x, 2.3, w, 1.16, fill=CARD, line=None, radius=0.06)
        tf = tb(s, x + 0.22, 2.42, 0.9, 0.26)
        para(tf, a, 10.5, ACC, True, first=True, line=1.0)
        tf = tb(s, x + 1.0, 2.42, w - 1.2, 0.26)
        para(tf, b_, 10, INK, True, first=True, line=1.0)
        tf = tb(s, x + 0.22, 2.8, w - 0.42, 0.4)
        para(tf, c, 9, GRAY, first=True, line=1.2)

    tf = tb(s, M, 3.86, 3.0, 0.26)
    para(tf, "风险与对策", 10, MUTED, True, first=True, line=1.0)
    for i, (a, b_) in enumerate(sl["risks"]):
        x = M + i * (w + g)
        y = 4.18
        tf = tb(s, x, y, w, 0.26)
        para(tf, a, 9.8, GRAY, True, first=True, line=1.0)
        tf = tb(s, x, y + 0.3, w - 0.1, 0.5)
        para(tf, b_, 9.2, INK, first=True, line=1.3)


def s_closing(prs, sl, total):
    s = new_slide(prs, dark=True)
    brand(s, dark=True)
    tf = tb(s, M, 2.62, 9.0, 0.3)
    para(tf, sl["kicker"], 10.5, ACC, True, first=True, line=1.0)
    tf = tb(s, M, 2.96, 10.0, 0.9)
    para(tf, sl["title"], 40, WHITE, True, first=True, line=1.1)
    tf = tb(s, M, 4.02, 9.4, 0.6)
    para(tf, sl["lead"], 14, RGBColor(0xC9, 0xCD, 0xD3), first=True, line=1.45)
    hline(s, M, 5.12, 11.6, RGBColor(0x3A, 0x40, 0x49), 1.0)
    for i, f in enumerate(sl["facts"]):
        tf = tb(s, M + i * 3.95, 5.34, 3.8, 0.3)
        para(tf, f, 9.5, RGBColor(0x9C, 0xA3, 0xAF), first=True, line=1.2)


RENDER = {
    "cover": s_cover, "team": s_team, "agenda": s_agenda, "pain": s_pain,
    "window": s_window, "funnel": s_funnel, "matrix": s_matrix, "pillars": s_pillars,
    "product": s_product, "shots": s_shots, "demo": s_demo, "canvas": s_canvas,
    "growth": s_growth, "closing": s_closing,
}


def main():
    prep_assets()
    prs = Presentation()
    prs.slide_width = Emu(int(SW * EMU_IN))
    prs.slide_height = Emu(int(SH * EMU_IN))
    total = len(SLIDES)
    for sl in SLIDES:
        RENDER[sl["kind"]](prs, sl, total)
        slide = prs.slides[-1]
        if sl["kind"] != "closing":
            foot(slide, sl["no"], total)
            srcline(slide, sl.get("source"))
        notes = slide.notes_slide.notes_text_frame
        notes.text = "【口播 %s】%s" % (sl["duration"], sl["talk"])
    out = os.path.join(OUT_DIR, "02-商业计划PPT-寸页流年OnePage.pptx")
    prs.core_properties.title = "寸页流年 · OnePage 商业计划"
    prs.core_properties.author = "OnePage 小组"
    prs.save(out)
    print("saved", out, os.path.getsize(out), "bytes,", len(prs.slides), "slides")


if __name__ == "__main__":
    main()
