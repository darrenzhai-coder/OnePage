"""把 Logo_Final.png（带灰底 + 右下角水印的 mockup）加工成图标源。

为什么需要这一步：`Logo_Final.png` 不是一张 logo，而是一张 mockup 图——
1024x1024、**无 alpha 通道**、浅灰纹理底、中间一块白色圆角卡片（真正的图标）、
右下角还有一枚「千问」水印。直接拿它跑 `tauri icon` 会把灰底和水印一起烘进图标
（实测：旧 32x32.png 四角 alpha 全为 255）。见 EVIDENCE.md E34。

做法：
1. 从四条边 BFS 泛洪标出「灰色背景」：低饱和（max-min<=14）且明度 188..243。
   用泛洪而不是全局阈值，是为了保住卡片内部那些浅灰线条——它们被白色卡面围着，
   从边界到不了，因此不会被误删。
2. 在不透明像素上做连通域，**只保留最大的一块**（卡片）。水印与背景色不同，
   泛洪吃不掉它，只有连通域能去掉。
3. 裁到卡片包围盒，补成正方形，四周留 3% 透明边距，LANCZOS 放大到 1024。

用法（仓库根目录执行）：
    python scripts/make-icon-source.py
    npx --prefix app-skeleton tauri icon app-skeleton/src-tauri/icons/logo-source.png

输出：app-skeleton/src-tauri/icons/logo-source.png（1024x1024 RGBA）

依赖：Pillow（仅开发期用，不是运行时依赖；不写进 package.json / Cargo.toml）
"""
import os
import sys
from collections import deque

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "Logo_Final.png")
DST = os.path.join(ROOT, "app-skeleton", "src-tauri", "icons", "logo-source.png")

BG_MAX_SAT = 14   # 灰：通道极差上限
BG_MIN_VAL = 188  # 太暗的（内容/阴影最深处）不算背景
BG_MAX_VAL = 243  # 纯白卡面（>=246）不算背景
MARGIN_RATIO = 0.03
OUT_SIDE = 1024


def is_bg(c):
    mx, mn = max(c), min(c)
    return (mx - mn) <= BG_MAX_SAT and BG_MIN_VAL <= mx <= BG_MAX_VAL


def flood_background(px, w, h):
    bg = bytearray(w * h)
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_bg(px[x, y]) and not bg[y * w + x]:
                bg[y * w + x] = 1
                dq.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(px[x, y]) and not bg[y * w + x]:
                bg[y * w + x] = 1
                dq.append((x, y))
    while dq:
        x, y = dq.popleft()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                i = ny * w + nx
                if not bg[i] and is_bg(px[nx, ny]):
                    bg[i] = 1
                    dq.append((nx, ny))
    return bg


def largest_component(px, bg, w, h):
    label = [0] * (w * h)
    cur = 0
    best_id, best_size, best_box = 0, 0, None
    for sy in range(h):
        for sx in range(w):
            i0 = sy * w + sx
            if bg[i0] or label[i0]:
                continue
            cur += 1
            q = deque([(sx, sy)])
            label[i0] = cur
            cnt = 0
            minx = maxx = sx
            miny = maxy = sy
            while q:
                x, y = q.popleft()
                cnt += 1
                minx = min(minx, x); maxx = max(maxx, x)
                miny = min(miny, y); maxy = max(maxy, y)
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h:
                        i = ny * w + nx
                        if not bg[i] and not label[i]:
                            label[i] = cur
                            q.append((nx, ny))
            if cnt > best_size:
                best_size, best_id, best_box = cnt, cur, (minx, miny, maxx, maxy)
    return label, best_id, best_size, best_box


def main():
    if not os.path.exists(SRC):
        print("missing source: %s" % SRC)
        return 2
    im = Image.open(SRC).convert("RGB")
    w, h = im.size
    px = im.load()
    print("source %s %dx%d" % (SRC, w, h))

    bg = flood_background(px, w, h)
    print("background pixels (flood from borders) = %d" % sum(bg))

    label, best_id, best_size, best_box = largest_component(px, bg, w, h)
    print("largest opaque component = %d px | box = %s" % (best_size, best_box))
    if best_size == 0:
        print("no opaque component found")
        return 3

    src = im.convert("RGBA")
    sp = src.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    op = out.load()
    dropped = 0
    for y in range(h):
        row = y * w
        for x in range(w):
            if label[row + x] == best_id:
                op[x, y] = sp[x, y]
            elif not bg[row + x]:
                dropped += 1
    print("non-background pixels dropped (watermark/stray) = %d" % dropped)

    x0, y0, x1, y1 = best_box
    card = out.crop((x0, y0, x1 + 1, y1 + 1))
    cw, ch = card.size
    side = max(cw, ch)
    margin = int(round(side * MARGIN_RATIO))
    canvas = Image.new("RGBA", (side + 2 * margin, side + 2 * margin), (0, 0, 0, 0))
    canvas.paste(card, ((canvas.width - cw) // 2, (canvas.height - ch) // 2), card)
    final = canvas.resize((OUT_SIDE, OUT_SIDE), Image.LANCZOS)
    final.save(DST)
    print("wrote %s | card = %s | margin = %dpx" % (DST, (cw, ch), margin))

    fa = final.load()
    corners = [fa[0, 0][3], fa[OUT_SIDE - 1, 0][3], fa[0, OUT_SIDE - 1][3], fa[OUT_SIDE - 1, OUT_SIDE - 1][3]]
    print("corner alphas = %s (must be 0)" % corners)
    print("center alpha  = %d (must be 255)" % fa[OUT_SIDE // 2, OUT_SIDE // 2][3])
    if any(corners) or fa[OUT_SIDE // 2, OUT_SIDE // 2][3] != 255:
        print("SELF-CHECK FAILED")
        return 4
    print("SELF-CHECK OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
