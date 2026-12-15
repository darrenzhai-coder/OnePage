# -*- coding: utf-8 -*-
"""Build 交付物/01-商业计划PPT提纲.md from slides_v2.py."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from slides_v2 import META, SLIDES, QA

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "交付物", "01-商业计划PPT提纲.md")


def mmss(s):
    m, sec = s.split(":")
    return int(m) * 60 + int(sec)


def fmt(t):
    return f"{t // 60}:{t % 60:02d}"


def bullets(sl):
    k = sl["kind"]
    L = []
    if k == "cover":
        L.append(f"**主标题**：{sl['title']}")
        L.append(f"**副标题**：{sl['lead']}")
        L.append(f"**署名**：{META['group']}｜组长 {META['leader']}｜{META['members']}｜{META['date']}")
        L.append("**配图**：工作台 · 甘特时间轴真实截图（右侧）")
    elif k == "team":
        L.append("**四个模块负责人**（卡片式，左上角常驻 logo）：")
        for code, role_cn, role_en, desc in sl["members"]:
            L.append(f"- **{code}**｜{role_cn} / {role_en}：{desc}")
        L.append("**协作机制**：" + "；".join(sl["tri"]))
        L.append("**四周里程碑**：W1 契约·外壳·数据层；W2 甘特·任务·课表·AI；W3 摄入·统计·首次出包；W4 整合·安装包·答辩")
    elif k == "agenda":
        L.append(f"**路线**：{sl['lead']}")
        for n, t, sub in sl["items"]:
            L.append(f"- {n} {t}（{sub}）")
    elif k == "pain":
        L.append("**三条真实场景（选自访谈记录）**")
        for tag, q in sl["quotes"]:
            L.append(f"- *{tag}*：{q}")
        L.append("**数据**：" + "；".join(f"{a} {b}" for a, b in sl["chips"]))
        _b = sl["bottom"]
        L.append(f"**结论**：{_b[3:] if _b.startswith('结论：') else _b}")
    elif k == "window":
        for v, kk, d in sl["stats"]:
            L.append(f"- **{v}**｜{kk}：{d}")
        L.append(f"**结论**：{sl['bottom']}")
    elif k == "funnel":
        for t, v, d in sl["tiers"]:
            L.append(f"- {t}：**{v}** — {d}")
        L.append("**用户分层**：")
        for a, b, c in sl["seg"]:
            L.append(f"- {a}：{b}（{c}）")
        L.append(f"> {sl['foot']}")
    elif k == "matrix":
        L.append(f"- 横轴：{sl['xlabel']}")
        L.append(f"- 纵轴：{sl['ylabel']}")
        L.append("- 落点：" + "、".join(p[0] for p in sl["points"]))
        L.append(f"**结论**：{sl['bottom']}")
    elif k == "pillars":
        L.append("**四根支柱**（2×2 卡片）：")
        for n, t, d in sl["pillars"]:
            L.append(f"- {n} {t}：{d}")
        L.append("**配图**：功能结构图（5 组 20 个功能单元，来自报告图 3）")
        L.append("**主动砍掉的三件事**：" + "；".join(f"{a} → {c}" for a, c in sl["cuts"]))
        L.append(f"**结论**：{sl['bottom']}")
    elif k == "product":
        L.append("**配图**：甘特主页真实截图（大图，占页面 60%）")
        for a, b in sl["callouts"]:
            L.append(f"- {a}：{b}")
        L.append(f"**结论**：{sl['bottom']}")
    elif k == "shots":
        L.append("**三张并排截图**：")
        for fn, cap in sl["shots"]:
            L.append(f"- {cap}")
        L.append("> 这一页几乎不讲话，用 25–30 秒让评委自己看界面。")
    elif k == "demo":
        for t, head, d in sl["steps"]:
            L.append(f"- {t}｜**{head}**：{d}")
        _f = sl["fallback"]
        L.append(f"**失败预案**：{_f[3:] if _f.startswith('预案：') else _f}")
        L.append(f"**结论**：{sl['bottom']}")
    elif k == "canvas":
        for a, b in sl["cells"]:
            L.append(f"- **{a}**：{b}")
        L.append("**定价**：" + "；".join(f"{a} {b}（{c}）" for a, b, c in sl["pricing"]))
        L.append(f"**结论**：{sl['bottom']}")
    elif k == "growth":
        L.append("**增长三步**：")
        for a, b, c in sl["steps"]:
            L.append(f"- {a}（{b}）：{c}")
        L.append("**风险与对策**：" + "；".join(f"{a}——{b}" for a, b in sl["risks"]))
    elif k == "closing":
        L.append("**收尾**：深色页，一句话 + 三个可复核数字，直接进问答。")
        for f in sl["facts"]:
            L.append(f"- {f}")
    return L


def main():
    total = sum(mmss(s["duration"]) for s in SLIDES)
    L = []
    L.append("# 商业计划 PPT 提纲（课堂汇报 + 答辩 · 10 分钟）\n")
    L.append(f"> 产品：**{META['product']}**　{META['tagline']}  ")
    L.append(f"> 小组：{META['group']}（组长 {META['leader']}；成员 {META['members']}）  ")
    L.append(f"> 场合：{META['course']}　汇报 {META['total']} + 答辩  ")
    L.append(f"> 结构：{len(SLIDES)} 页，逐页时长合计 **{fmt(total)}**  ")
    L.append("> 设计取向：**分工前置、左上角常驻 logo 与名称、多真实界面少文字**。\n")
    L.append("---\n")

    L.append("## 一、总览与时间分配\n")
    L.append("| 页码 | 主题 | 主线 | 时长 | 累计 | 页面形态 |")
    L.append("|---|---|---|---|---|---|")
    form = {"cover": "大图封面", "team": "四人卡片", "agenda": "五格导航", "pain": "引文卡片",
            "window": "三个大数字", "funnel": "漏斗", "matrix": "2×2 矩阵", "pillars": "卡片 + 结构图",
            "product": "整屏截图", "shots": "三图并排", "demo": "三步分镜", "canvas": "三块 + 定价",
            "growth": "三步 + 风险", "closing": "深色收尾"}
    acc = 0
    for s in SLIDES:
        acc += mmss(s["duration"])
        L.append(f"| P{s['no']} | {s['title']} | {s['kicker']} | {s['duration']} | {fmt(acc)} | {form.get(s['kind'], '')} |")
    L.append(f"| — | **合计** | — | **{fmt(total)}** | — | — |\n")
    L.append("> 结构逻辑：**谁在做（P2）→ 为什么做（P4–P5）→ 值多少（P6–P7）→ 怎么做（P8–P10）→ 怎么活（P12–P13）**。")
    L.append("> 把分工放在最前面，是先给评委一个「这活真的有人干」的印象，后面所有结论才有人信。\n")
    L.append("> 视觉配比：14 页里有 **6 页是真实界面截图或结构化图表**（P1、P6、P7、P8、P9、P10），纯文字页只保留引文、数字与结论三句。\n")
    L.append("---\n")

    L.append("## 二、逐页提纲\n")
    for s in SLIDES:
        L.append(f"### P{s['no']}　{s['title']}　`{s['duration']}`　[{s['kicker']}]\n")
        L.append(f"**页面主张**：{s['lead']}\n")
        for b in bullets(s):
            if b.startswith(">") or b.startswith("**"):
                if L and L[-1].startswith("- "):
                    L.append("")
                L.append(b)
            elif b.startswith("- "):
                L.append(b)
            else:
                L.append("- " + b)
        L.append("")
        if s.get("source"):
            L.append(f"**数据出处**：{s['source']}\n")
        n = len(s["talk"])
        L.append(f"**口播（{mmss(s['duration'])} 秒 / {n} 字，约 {round(n / (mmss(s['duration']) / 60))} 字每分）**：{s['talk']}\n")

    L.append("---\n")
    L.append("## 三、答辩预案（12 问）\n")
    L.append("> 用途：把每问压到 30–60 秒，回答结构固定为「先给判断 → 再给证据 → 最后给边界」。\n")
    for i, (q, a) in enumerate(QA, 1):
        L.append(f"**Q{i}. {q}**\n")
        L.append(f"{a}\n")

    L.append("---\n")
    L.append("## 四、演练清单（上台前做三遍）\n")
    L.append("1. **计时**：按 P1–P14 掐表。超时优先压缩 P5（为什么是现在）与 P13（增长），不动 P9（真实界面）与 P10（三图并排）。")
    L.append("2. **演示**：安装包放 U 盘根目录；先在一台**没装过**的机器上跑一遍 60 秒闭环，确认 WebView2 正常。")
    L.append("3. **断网演练**：AI 那一步需要联网与 Key，拔网线时直接切 90 秒录屏，不在台上调试。")
    L.append("4. **口径检查**：报告、PPT、答辩三处数字必须一致——本组基准数字见下表。\n")
    L.append("| 口径 | 数值 | 出处 |")
    L.append("|---|---|---|")
    L.append("| 测试规模 | 43 个测试文件 / 487 条用例 | 发布说明 0.2.0-rc1 |")
    L.append("| 安装包 | OnePage_0.2.0_x64-setup.exe，25.9 MB | 同上 |")
    L.append("| 冷启动 | 3 次 2.11 / 0.62 / 0.62 s，中位 0.62 s | 同上（热缓存状态，已知局限） |")
    L.append("| 验收判定 | 76 条：通过 27 / 未做 16 / 不适用 33 | docs/SPEC-7.2-ADJUDICATION.md |")
    L.append("| 团队投入 | 4 人 / 4 周 / 估算 77 人日 | 开发分工与协作契约 v1.0 |")
    L.append("| 市场基数 | 本专科在校生 3891.26 万 | 教育部 2024 年统计公报 |")
    L.append("")
    L.append("> 一致性要求：凡是讲「做完了」的地方，都能对应到一条可复跑的验证记录；凡是没做完的，都在已知问题 16 条里写明。")
    L.append("> 引用规则：每页的「数据出处」与课程报告文末参考文献［1］—［8］一一对应；假设性数字必须标「假设」。\n")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w", encoding="utf-8").write("\n".join(L))
    print("wrote", OUT, os.path.getsize(OUT), "bytes | total", fmt(total))


if __name__ == "__main__":
    main()
