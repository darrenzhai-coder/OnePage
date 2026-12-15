# src/modules/stats — 统计与回顾（D1）

> 负责人：szh。目录所有权：仅本目录（+ 仓库根的 `tests/`、`scripts/`、`docs/`）。
> 规格来源：F9 统计与回顾、F16.2 度量口径、F16.5 本地计数器；任务书 `开发者任务书/szh.md` 第 3 节 D1。

## 一、能做什么（v1.0a）

| 能力 | 说明 |
|---|---|
| 本周完成率 | 本周完成数 ÷ 截止在本周的任务数；分母为 0 显示「数据不足」而不是 0 |
| 本周新增 / 逾期 | 新增按 `createdAt` 所在周；逾期 = 截止日早于今天且未完成 |
| 计划时长类型分布 | Σ(计划时长 × 投入权重) 按任务类型聚合，环形图 + 条形图（手写 SVG） |
| 未填时长估算 | 用同类型历史中位数估算，标注「估算」，**不计入占比** |
| 近 4 周趋势 | 完成率实线 + 逾期率虚线，数据不足时显示「数据不足」 |
| 逾期列表 | 按逾期天数降序，展示任务 / 类型 / 截止日 / 逾期天数 |
| 数据质量提示 | 未填时长占比、未标注方向占比、任务类型缺失占比（三项均为 0 也显示） |
| 本地使用计数 | 任务创建 / 完成次数、活跃日、功能打开次数（F16.5，只读本地表） |
| 周报导出 | 任务明细 CSV + 周报汇总 CSV（UTF-8 BOM + CRLF，Excel 双击可读） |
| 独立演示 | `VITE_USE_MOCK=1` 或数据层未就绪时自动用 fixtures（30 任务 / 6 类型） |

## 二、目录结构

```
src/modules/stats/
├─ index.tsx                 # 模块入口（default export ModuleDefinition，外壳自动发现）
├─ module-definition.ts      # 模块元信息（id/name/icon/order/route/permissions）
├─ StatsPage.tsx             # 页面容器：取数、周切换、导出、错误与空状态
├─ stats.module.css          # CSS Modules，只用 contracts 里的 CSS 变量
├─ components/
│  ├─ charts.tsx             # 手写 SVG：环形图 / 条形图 / 折线图
│  └─ panels.tsx             # 指标卡、逾期表、数据质量、本地计数、空状态
├─ hooks/use-stats-data.ts   # 数据加载状态机（loading / ready / error）
├─ data/
│  ├─ index.ts               # 取数入口：repository ↔ mock 回退
│  ├─ types.ts               # 数据源契约与错误类型
│  ├─ repository-source.ts   # 调用 hhy 的 repository（运行时探测 + 字段校验）
│  ├─ mock-source.ts         # fixtures 数据源
│  └─ demo.ts                # 演示数据构造器（相对锚点日期，含 30 个任务）
└─ lib/
   ├─ dates.ts               # 本地日期/周窗口（纯函数，UTC 运算防差一天）
   ├─ metrics.ts             # 完成率 / 逾期 / 趋势 / 数据质量
   ├─ duration.ts            # 计划时长占比 + 同类型中位数估算
   ├─ csv.ts                 # CSV 生成与回读解析（互为逆操作）
   ├─ counters.ts            # 本地计数器汇总
   ├─ format.ts              # 展示格式化
   └─ download.ts            # Blob 下载（失败时页面降级为手动复制）
```

## 三、口径（与规格 / 任务书对齐）

1. **本周完成率** = 本周完成数 ÷ 截止在本周的任务数（`dueDate ∈ [周一, 周日]`）；分母 0 → `null` → UI「数据不足」。
2. **计划时长占比** = Σ(`planMinutes` × `weight`) 按 `typeId` 聚合；未填时长用同类型中位数估算并标注「估算」，估算值只展示、**不进入占比分母**。
3. **逾期** = `dueDate < 今天` 且 `status !== 'done'`；已删除（`deletedAt`）任务一律不统计。
4. **数据质量**：未填时长 / 未标注方向 / 类型缺失，均为「计数 ÷ 任务总数」，分母为 0 时为 `null`。
5. **趋势**：近 4 周窗口，完成率与逾期率（逾期率按当前状态回算，契约暂无 `completedAt`，见 `DEV_NOTES.md`）。

## 四、与数据层（hhy）的对接

本模块**不写 SQL、不开库**，只调用 repository。期望 `src/lib/db` 导出：

```ts
listTasks(filter?: { startDate?: ISODate; endDate?: ISODate; includeDeleted?: boolean }): Promise<Task[]>
getTaskTypes(): Promise<TaskType[]>
listLocalCounters(from: ISODate, to: ISODate): Promise<LocalCounter[]>
```

- 采用「运行时探测 + 字段校验」：函数存在即接入；缺函数时抛 `STATS_REPOSITORY_UNAVAILABLE`，页面回退 fixtures 并显示黄色提示条（不白屏、不 0 数据）。
- 字段校验失败的任务会被跳过并计入 warning（不会让整页崩）。
- 数据层就绪后无需改本模块代码。

## 五、独立自测

在工程根目录（含 `package.json`）执行：

```powershell
pnpm install
pnpm test                          # Vitest：tests/unit + tests/integration + tests/contract + tests/hygiene
pnpm exec tsc -p tests/tsconfig.json   # 连 tests 一起做严格类型检查
$env:VITE_USE_MOCK=1; pnpm dev     # 浏览器里看统计页（无需 Rust）
```

单测覆盖的关键纯函数：日期解析/周窗口、完成率、逾期、趋势、中位数估算、CSV 生成与回读、计数器汇总、模块契约、目录边界（禁止 SQL/any/死颜色）。

## 六、已知限制（v1.0a）

- 契约没有 `completedAt` 字段：趋势里的历史周完成率/逾期率按「当前状态回算」，见 `DEV_NOTES.md` 的变更申请。
- 导出走 Blob 下载；若 WebView2 拦截，页面会给出可复制的原始 CSV。长期方案是请 zfk 加「保存文件」命令（`DEV_NOTES.md` 已列）。
- 统计只覆盖当前任务表，不做学期筛选（学期维度复盘属 v1.1）。
