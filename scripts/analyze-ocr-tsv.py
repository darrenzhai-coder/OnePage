#!/usr/bin/env python3
"""analyze-ocr-tsv.py —— 读取 tesseract TSV，输出词坐标、行聚类，并保存 words JSON。

用法：python scripts/analyze-ocr-tsv.py <in.tsv> <out.json>
"""
import csv
import json
import sys

if len(sys.argv) < 3:
    print(__doc__)
    sys.exit(2)

rows = []
with open(sys.argv[1], encoding="utf-8") as handle:
    for row in csv.DictReader(handle, delimiter="\t"):
        if row.get("level") != "5":
            continue
        text = (row.get("text") or "").strip()
        if not text:
            continue
        rows.append({
            "text": text,
            "left": int(row["left"]),
            "top": int(row["top"]),
            "width": int(row["width"]),
            "height": int(row["height"]),
            "conf": float(row["conf"]),
        })

if not rows:
    print("NO-WORDS")
    sys.exit(1)

print(f"words={len(rows)}")
print(f"x={min(r['left'] for r in rows)}..{max(r['left'] + r['width'] for r in rows)}")
print(f"y={min(r['top'] for r in rows)}..{max(r['top'] + r['height'] for r in rows)}")

rows.sort(key=lambda r: (r["top"], r["left"]))
lines = []
for row in rows:
    if lines and abs(row["top"] - lines[-1][0]["top"]) <= 10:
        lines[-1].append(row)
    else:
        lines.append([row])

print(f"lines={len(lines)}")
for line in lines[:26]:
    y = line[0]["top"]
    text = " ".join(f"{w['text']}@{w['left']}" for w in line)
    print(f"y={y:4d} | {text}")

with open(sys.argv[2], "w", encoding="utf-8") as handle:
    json.dump(rows, handle, ensure_ascii=False, indent=1)
print(f"saved {sys.argv[2]}")