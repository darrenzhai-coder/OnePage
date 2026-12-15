# B3 学期与课表 · src/modules/semester

## 职责

学期/课程/作息表/考试管理 → 周课表（单双周）→ 课程与考试一键生成**幂等**时间块任务。

## 关键文件

| 文件 | 作用 |
|---|---|
| `index.tsx` | 模块入口（id=`semester`, order=20） |
| `SemesterPage.tsx` | 一页装下：学期 / 作息表 / 课程 / 考试 / 周课表 / 生成 |
| `SemesterCrud.tsx` | 学期列表（切换、删除）+ 新建表单 |
| `ExamEditor.tsx` | 考试录入 + 倒计时 + 生成 |
| `TimetableGrid.tsx` | 7×N 周课表网格，支持全部/单周/双周 |
| `sections.ts` | 作息表换算（纯函数）：第 n 节 = 08:00 + (n−1)×55 分钟 |
| `week-index.ts` | 教学周次、当前周次、单双周（纯函数） |
| `generate-blocks.ts` | 课程 → 时间块（幂等，`seriesId = course:<id>:<date>`） |
| `exams.ts` | 考试 → 时间块（幂等，`seriesId = exam:<id>`） |
| `semester-store.ts` | 学期/课程/考试的本地状态 + 纯函数增删改 |

## 接入方式

1. 自动注册，无需改中央文件。
2. 数据层：`semester-store.ts` 换成 hhy 的 `SemesterRepo` / `CourseRepo`（接口见交付文档 B4）；
   `mock-task-store.ts` 换成 `TaskRepo`。
3. **给 A2（甘特）的约定**：时间块任务用 `form='time-block'`、`seriesId` 前缀 `course:` / `exam:` 判定来源，
   考试块的 `tags` 里有「考试」字样，可据此走独立泳道。

## 依赖的外部接口

| 依赖 | 缺了会怎样 | 现状 |
|---|---|---|
| `SemesterRepo` / `CourseRepo` | 用 localStorage，刷新保留但不能多设备/多学期共享 | 无签名，等 hhy |
| `TaskRepo.createBatch` / `findBySeries` | 用 mock；幂等靠 `findBySeries` | 等 hhy |
| 时间块的「时刻」字段（变更申请 C1） | 只能写日期 + `planMinutes`，时段记在 tags，甘特画不出真实起止 | 代码里留了 `USE_DATETIME_TIME_BLOCK` 开关 |

## 自测

```powershell
pnpm test src/modules/semester
```

覆盖：作息表 6 项、周次 10 项、生成幂等 15 项、考试 12 项、学期 CRUD 12 项。
