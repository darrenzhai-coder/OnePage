# 寸页流年 · OnePage

大学生任务工作台（Tauri v2 + React 桌面应用）：任务、课表、智能摄入、AI 助手、统计回顾，数据仅存本机。

---

## 版本发布说明 — v27.0.3（2026-12-16）

### 数据安全（P0）
- 恢复备份改为「旧库改名保留 → 替换 → 清理」，任一步失败自动回滚，不再先删旧库
- `db_tx` 落实写语句白名单（仅 INSERT/UPDATE/DELETE，拒绝多语句与 DROP/PRAGMA 等）
- 备份禁止覆盖已存在文件；改用 `VACUUM INTO` 一致性快照，校验覆盖全部用户表
- 数据库不可用时写操作显式报错，不再写入内存伪装成功（重启丢数据）

### 正确性
- 调度缓存订阅任务变更事件统一失效；补齐快速录入、甘特重命名/拖拽/平移/创建的变更广播
- 课程保存/删除、今日待办勾选失败时回滚并提示；任务抽屉加载防竞态
- AI 抽屉首次自动发送等待配置加载完成；甘特 Ctrl+Z 不再劫持输入框文本撤销

### 性能
- 8 个模块页面 `React.lazy` 懒加载（甘特首页保持静态预载）+ 加载骨架屏
- Lucide 全量图标索引改显式图标表：**主包 1307 kB → 423 kB（-68%）**
- xlsx 0.18.5 → 0.20.3（修复 CVE-2023-30533、CVE-2024-22363）；移除 5 个零引用 JS 依赖

### 外观精修
- 新增 7 级间距阶梯与字重令牌；`ui-card` 阴影与相邻卡片节奏间距
- 深空主题卡片去阴影、改边框分层；品牌流光降频至 6s
- 四套主题状态提示对比度全部达标（a11y 断言 9 → 21 项）
- 按钮统一收口到全局 `ui-btn-primary / ui-btn-ghost`，删除模块私有限定样式

### 新手可用性
- 清除用户界面的内部/开发者措辞（公式、B1、schema、fixtures、mock 等）
- CSV 导入新增**课表/任务模板下载**（表头 + 示例行，带 BOM 防 Excel 乱码）
- AI 配置改服务商预设（DeepSeek / OpenAI / 自定义），自动填地址与模型，附 Key 申请入口
- AI 抽屉「去设置」直达 AI 分区；新建任务/课程仅显示核心字段，高级项默认折叠
- 学期逐节作息收叠为可选项；摄入状态技术详情改悬浮展示；统计口径改 ⓘ 悬浮说明

### 后端健壮性
- 通知：设置/任务查询失败显式记录，发送成功才标记已提醒，非 ASCII 时间输入不再 panic
- OCR：图片尺寸/TSV 解析/课程块检测移入 `spawn_blocking`；sidecar 60s 超时
- 托盘图标缺失改为错误上抛；前端测试强制复用生产迁移清单（双向校验）
- 新增数据层诊断通道：`settings-fallback.json` 的 `debug.lastDbError` 键

### 构建与发布
- 版本号 27.0.3（package.json / tauri.conf.json / Cargo.toml 同步）
- 新增 `pnpm build:release`：构建后自动清除 `BUILD_UNSAFE` 标记（修复直接运行 release exe 的误报弹窗）

### 验证
- `tsc --noEmit` 零错误
- 前端 49 个测试文件、**546 个用例全部通过**（含主题 a11y 与模块边界守护）
- Rust **26 个单元测试全部通过**（含备份/恢复/白名单/免打扰边界）

---

## 安装包获取

- 本仓库**不包含** `release/` 目录：安装包（约 27 MB/个）属于构建产物，已通过 `.gitignore` 排除，不进版本库。
- 分发渠道：**GitHub Releases**（发布时上传 `OnePage_27.0.3_x64-setup.exe`）。
- 自行构建：

  ```powershell
  cd app-skeleton
  pnpm install
  pnpm build:release
  # 产物：src-tauri/target/release/bundle/nsis/OnePage_27.0.3_x64-setup.exe
  ```

## 本地运行

- 直接运行：双击根目录 `启动应用.cmd`（优先 release 产物）
- 开发模式：`cd app-skeleton && pnpm tauri dev`
- 注意：OCR sidecar（`src-tauri/binaries/` 的 tesseract 及 dll）与 `resources/tessdata/` 语言包不入库，克隆后按 `app-skeleton/src-tauri/binaries/README.md` 放置。