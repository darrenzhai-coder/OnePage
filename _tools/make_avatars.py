# -*- coding: utf-8 -*-
"""Cut out portraits and export circular avatars.

Matting paths
  * photo already carries an alpha channel  -> use it
  * cluttered photo                         -> GrabCut with a *mask* init:
        outer ring = probable background, inner = probable foreground,
        face ellipse = definite foreground. Then keep the face's component.
"""
import os
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "WorkerPic")
OUT = os.path.join(ROOT, "交付物", "deck_assets")
os.makedirs(OUT, exist_ok=True)

SIZE = 720
RING = "#E3E5E8"


def load(path, maxside=1800):
    im = ImageOps.exif_transpose(Image.open(path))
    alpha = None
    if im.mode in ("RGBA", "LA"):
        a = im.getchannel("A")
        amin = np.array(a)
        if amin.min() < 250:            # has real transparency
            alpha = amin
    im = im.convert("RGB")
    if max(im.size) > maxside:
        s = maxside / max(im.size)
        im = im.resize((int(im.size[0] * s), int(im.size[1] * s)), Image.LANCZOS)
        if alpha is not None:
            alpha = np.array(Image.fromarray(alpha).resize(im.size, Image.LANCZOS))
    return np.array(im), alpha


def face_box(bgr):
    cas = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    faces = cas.detectMultiScale(g, 1.08, 6, minSize=(80, 80))
    if len(faces) == 0:
        return None
    return tuple(int(v) for v in max(faces, key=lambda r: r[2] * r[3]))


def biggest_component(mask, seed=None):
    n, lab, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
    if n <= 1:
        return mask
    if seed is not None and lab[seed[1], seed[0]] != 0:
        return np.where(lab == lab[seed[1], seed[0]], 255, 0).astype(np.uint8)
    idx = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    return np.where(lab == idx, 255, 0).astype(np.uint8)


def fill_holes(mask):
    h, w = mask.shape
    ff = mask.copy()
    fm = np.zeros((h + 2, w + 2), np.uint8)
    cv2.floodFill(ff, fm, (0, 0), 255)
    return cv2.bitwise_or(mask, cv2.bitwise_not(ff))


def matte_grabcut(rgb, fb):
    h, w = rgb.shape[:2]
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    fx, fy, fw, fh = fb

    # rect ring: generous; tight rect: head + shoulders
    ox = int(max(2, fx - fw * 1.15)); oy = int(max(2, fy - fh * 0.75))
    ow = int(min(w - ox - 2, fw * 3.4)); oh = int(min(h - oy - 2, fh * 4.6))
    tx = int(max(2, fx - fw * 0.60)); ty = int(max(2, fy - fh * 0.50))
    tw = int(min(w - tx - 2, fw * 2.2)); th = int(min(h - ty - 2, fh * 3.7))

    m = np.full((h, w), cv2.GC_BGD, np.uint8)
    m[oy:oy + oh, ox:ox + ow] = cv2.GC_PR_BGD
    m[ty:ty + th, tx:tx + tw] = cv2.GC_PR_FGD
    cv2.ellipse(m, (fx + fw // 2, fy + fh // 2), (int(fw * 0.42), int(fh * 0.46)),
                0, 0, 360, cv2.GC_FGD, -1)

    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    cv2.grabCut(bgr, m, None, bgd, fgd, 7, cv2.GC_INIT_WITH_MASK)
    fg = np.where((m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, k, iterations=2)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, k, iterations=1)
    fg = biggest_component(fg, seed=(fx + fw // 2, fy + fh // 2))

    # ---- second pass: refine against残留在身后的椅背/背景 ----
    core = cv2.erode(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
    m2 = np.full((h, w), cv2.GC_BGD, np.uint8)
    near = cv2.dilate(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (45, 45)))
    m2[near > 0] = cv2.GC_PR_BGD
    band = cv2.dilate(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21)))
    m2[band > 0] = cv2.GC_PR_FGD
    m2[core > 0] = cv2.GC_FGD
    bgd2, fgd2 = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    cv2.grabCut(bgr, m2, None, bgd2, fgd2, 6, cv2.GC_INIT_WITH_MASK)
    fg2 = np.where((m2 == cv2.GC_FGD) | (m2 == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    fg2 = cv2.morphologyEx(fg2, cv2.MORPH_CLOSE, k, iterations=2)
    fg2 = cv2.morphologyEx(fg2, cv2.MORPH_OPEN, k, iterations=1)
    fg2 = biggest_component(fg2, seed=(fx + fw // 2, fy + fh // 2))
    if (fg2 > 0).sum() > (fg > 0).sum() * 0.55:
        fg = fg2
    return fg


def build(path, code):
    rgb, alpha = load(path)
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    h, w = rgb.shape[:2]
    fb = face_box(bgr)
    if fb is None:
        raise RuntimeError("no face detected: " + path)

    if alpha is not None:
        fg = alpha
        fg = biggest_component(fg, seed=(fb[0] + fb[2] // 2, fb[1] + fb[3] // 2))
        print("  using embedded alpha")
    else:
        fg = matte_grabcut(rgb, fb)
    fg = fill_holes(fg)

    fx, fy, fw, fh = fb
    ccx = fx + fw / 2
    ccy = fy + fh * 0.82
    side = int(fh * 2.9)
    side = min(side, w, h)
    x0 = int(max(0, min(ccx - side / 2, w - side)))
    y0 = int(max(0, min(ccy - side / 2, h - side)))

    crop = rgb[y0:y0 + side, x0:x0 + side]
    a = fg[y0:y0 + side, x0:x0 + side]
    a = cv2.GaussianBlur(a, (0, 0), max(1.0, side * 0.0035))

    img = Image.fromarray(crop).resize((SIZE, SIZE), Image.LANCZOS)
    av = Image.fromarray(a).resize((SIZE, SIZE), Image.LANCZOS)

    ss = 4
    circ = Image.new("L", (SIZE * ss, SIZE * ss), 0)
    ImageDraw.Draw(circ).ellipse((0, 0, SIZE * ss - 1, SIZE * ss - 1), fill=255)
    circ = circ.resize((SIZE, SIZE), Image.LANCZOS)
    av = Image.composite(av, Image.new("L", (SIZE, SIZE), 0), circ)

    out = img.convert("RGBA")
    out.putalpha(av)
    ImageDraw.Draw(out).ellipse((2, 2, SIZE - 3, SIZE - 3), outline=RING, width=4)

    dst = os.path.join(OUT, "avatar_%s.png" % code)
    out.save(dst)
    print("wrote", dst, os.path.getsize(dst))


if __name__ == "__main__":
    jobs = [
        ("hhy.jpg", "hhy"),
        ("szh.jpg", "szh"),
        ("JianliPic.png", "zfk"),
        ("ljj.jpg", "ljj"),
    ]
    for fn, code in jobs:
        p = os.path.join(SRC, fn)
        if os.path.exists(p):
            build(p, code)
        else:
            print("missing", p)
