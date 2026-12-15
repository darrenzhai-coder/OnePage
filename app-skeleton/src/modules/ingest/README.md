# B2 智能摄入 · src/modules/ingest

## 职责

把外部信息变成任务：截图/文本 → OCR（或直接文本）→ 规则抽取 → **逐条确认** → 去重 → 批量入库。
硬规则：**解析结果必须经用户确认，取消不写任何数据**。

## 关键文件

| 文件 | 作用 |
|---|---|
| `index.tsx` | 模块入口（id=`ingest`, order=30） |
| `IngestPage.tsx` | 两个入口：粘贴文本 / 图片 OCR；去重开关；入库统计 |
| `ConfirmPanel.tsx` | 确认面板：逐条编辑、批量勾选、按形态校验、低置信度高亮、疑似重复提示 |
| `rules.ts` | 规则抽取内核（纯函数）：多条目切分、日期/时间/课程/截止词、可解释置信度 |
| `dedupe.ts` | 去重：同课程 + 同截止；拿不到课程名时不判重 |
| `pipeline.ts` | `analyze()` / `commit()` 编排 |
| `ocr-client.ts` | OCR 适配：真命令优先，未实现时按文件名回放样本并标 `replay=true` |
| `mock-task-store.ts` | 假任务仓库 |

## 接入方式

1. 自动注册，无需改中央文件。
2. `ocr-client.ts` 是真 OCR 的**唯一接入点**：`invoke('ocr_image', { imagePath })`；
   真命令就绪后删掉回退分支即可，其余代码不动。

## 依赖的外部接口

| 依赖 | 缺了会怎样 | 现状 |
|---|---|---|
| `ocr_image` | 走样本回放（按图片文件名匹配 `fixtures/ocr-samples/*.txt`），界面明确标「样本回放」 | 骨架返回 `OCR_NOT_IMPLEMENTED` |
| `clipboard-manager:allow-read-image` | 「粘贴截图」不可用，只能选文件 | 插件默认零授权 |
| 临时目录写文件（`save_temp_image` 或 `fs:allow-write-file`+scope） | 图片无法先落盘再 OCR | `fs:default` 不含写权限 |
| `TaskRepo.createBatch` | 用 mock 落库；真仓库必须**单事务** | 等 hhy 的 A1 |

## 样本集

`fixtures/ocr-samples/` 有 4 个样本 + `expected.json`（字段级期望）。
`accuracy.test.ts` 会自动计分并打印准确率，低于 60% 直接失败。

> ⚠️ 当前样本是按真实通知形态**手写**的文本，规则与样本同源，准确率会偏高；
> 接真 OCR 后必须用真实截图重跑一次。

## 自测

```powershell
pnpm test src/modules/ingest
```

覆盖：规则抽取 31 项、去重 11 项、流水线 9 项、准确率 1 项。
