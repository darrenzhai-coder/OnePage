# -*- coding: utf-8 -*-
import ast
p = r"_tools\make_avatars.py"
s = open(p, encoding="utf-8").read()

old = '''    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    cv2.grabCut(bgr, m, None, bgd, fgd, 7, cv2.GC_INIT_WITH_MASK)
    fg = np.where((m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)

    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, k, iterations=2)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, k, iterations=1)
    return biggest_component(fg, seed=(fx + fw // 2, fy + fh // 2))'''

new = '''    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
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
    return fg'''

assert old in s
s = s.replace(old, new)
open(p, "w", encoding="utf-8").write(s)
ast.parse(s)
print("two-pass matting added")
