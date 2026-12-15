#!/usr/bin/env python3
"""ocr-tsv-to-text.py —— 按 0.2.3 的 Rust 逻辑（top 聚行 + left 排序）把 TSV 还原成多行文本。

用法：python scripts/ocr-tsv-to-text.py <in.tsv> <out.txt>
"""
import csv
import sys

if len(sys.argv) < 3:
    print(__doc__)
    sys.exit(2)

words = []
with open(sys.argv[1], encoding="utf-8") as handle:
    for row in csv.DictReader(handle, delimiter="\t"):
        if row.get("level") != "5":
            continue
        text = (row.get("text") or "").strip()
        if not text:
            continue
        words.append((int(row["top"]), int(row["left"]), text))

words.sort(key=lambda w: (w[0], w[1]))
lines = []
for top, left, text in words:
    if lines and abs(top - lines[-1][0][0]) <= 8:
        lines[-1].append((left, text))
    else:
        lines.append([(top, text)])

out = []
for line in lines:
    ordered = sorted(line, key=lambda item: item[0])
    out.append(" ".join(item[1] for item in ordered))

with open(sys.argv[2], "w", encoding="utf-8") as handle:
    handle.write("\n".join(out))
print(f"lines={len(out)} saved={sys.argv[2]}")