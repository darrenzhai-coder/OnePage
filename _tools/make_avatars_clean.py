# -*- coding: utf-8 -*-
"""Clean circular photo avatars (no matting): square crop around the face + circle mask.

Used for the photos where automatic matting left background residue.
"""
import os
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "WorkerPic")
OUT = os.path.join(ROOT, "交付物", "deck_assets")
SIZE = 720
RING = "#E3E5E8"


def face_box(bgr):
    cas = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    faces = cas.detectMultiScale(g, 1.08, 6, minSize=(80, 80))
    if len(faces) == 0:
        return None
    return tuple(int(v) for v in max(faces, key=lambda r: r[2] * r[3]))


def build(fn, code):
    im = ImageOps.exif_transpose(Image.open(os.path.join(SRC, fn))).convert("RGB")
    w, h = im.size
    rgb = np.array(im)
    fb = face_box(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
    if fb is None:
        raise RuntimeError("no face: " + fn)
    fx, fy, fw, fh = fb

    ccx, ccy = fx + fw / 2, fy + fh * 0.85
    side = min(int(fh * 2.9), w, h)
    x0 = int(max(0, min(ccx - side / 2, w - side)))
    y0 = int(max(0, min(ccy - side / 2, h - side)))
    crop = im.crop((x0, y0, x0 + side, y0 + side)).resize((SIZE, SIZE), Image.LANCZOS)

    ss = 4
    circ = Image.new("L", (SIZE * ss, SIZE * ss), 0)
    ImageDraw.Draw(circ).ellipse((0, 0, SIZE * ss - 1, SIZE * ss - 1), fill=255)
    circ = circ.resize((SIZE, SIZE), Image.LANCZOS)

    out = crop.convert("RGBA")
    out.putalpha(circ)
    ImageDraw.Draw(out).ellipse((2, 2, SIZE - 3, SIZE - 3), outline=RING, width=4)
    dst = os.path.join(OUT, "avatar_%s.png" % code)
    out.save(dst)
    print("wrote", dst, os.path.getsize(dst))


def white_placeholder(code):
    out = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.ellipse((2, 2, SIZE - 3, SIZE - 3), fill=(255, 255, 255, 255),
              outline=RING, width=4)
    try:
        from PIL import ImageFont
        f = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 150)
        txt = code.upper()
        bb = d.textbbox((0, 0), txt, font=f)
        d.text(((SIZE - (bb[2] - bb[0])) / 2 - bb[0], (SIZE - (bb[3] - bb[1])) / 2 - bb[1]),
               txt, font=f, fill=(226, 229, 233, 255))
    except Exception:
        pass
    dst = os.path.join(OUT, "avatar_%s.png" % code)
    out.save(dst)
    print("wrote", dst, os.path.getsize(dst))


if __name__ == "__main__":
    build("hhy.jpg", "hhy")
    build("szh.jpg", "szh")
    build("ljj.jpg", "ljj")
    white_placeholder("jcy")
