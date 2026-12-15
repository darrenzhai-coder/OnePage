# -*- coding: utf-8 -*-
import os
from PIL import Image, ImageOps
import importlib.util as u

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "WorkerPic")
for f in sorted(os.listdir(D)):
    p = os.path.join(D, f)
    if not os.path.isfile(p):
        continue
    im = Image.open(p)
    im = ImageOps.exif_transpose(im)
    print("%-16s %-5s %sx%s  %.1f MB  mode=%s" % (f, im.format, im.size[0], im.size[1],
                                                   os.path.getsize(p) / 1e6, im.mode))
print("rembg:", bool(u.find_spec("rembg")))
print("cv2:", bool(u.find_spec("cv2")))
print("scipy:", bool(u.find_spec("scipy")))
print("skimage:", bool(u.find_spec("skimage")))
