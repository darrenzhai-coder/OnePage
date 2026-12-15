# -*- coding: utf-8 -*-
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from slides import SLIDES

tot = 0
for s in SLIDES:
    n = len(s["talk"])
    tot += n
    print("P%-2d %6s  %4d 字  →  %.1f 字/秒" % (s["no"], s["duration"], n,
                                                n / (int(s["duration"].split(":")[0]) * 60 + int(s["duration"].split(":")[1]))))
print("total chars", tot, "→", round(tot / 600 * 60), "字/分")
print("char/3.4 (210 字每分) per slide:")
for s in SLIDES:
    sec = max(15, round(len(s["talk"]) / 3.4))
    print("  P%-2d %4ds" % (s["no"], sec), end="")
print()
print("sum at 3.4 char/s:", sum(max(15, round(len(s["talk"]) / 3.4)) for s in SLIDES))
