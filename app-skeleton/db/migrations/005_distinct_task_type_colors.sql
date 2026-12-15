-- migrations/005_distinct_task_type_colors.sql —— A3：让内置类型颜色彼此可区分
--
-- 背景（EVIDENCE E28 / E35）：
--   规格书 §7.2 行 947 要求「类型色板相邻色 ΔE ≥ 20」。实测库里 3 个类型中，
--   迁移 004 的兜底类型 default-type 用了 #9ca3af，与用户库里「未分类」的 #9ca3af
--   完全相同 → ΔE76 = 0，不满足要求。
--   同时旧渲染按「状态」选文字色，把白字压在这个 #9ca3af 上只有 2.54:1（要求 4.5）——
--   那一半已由 bar-text-color.ts（pickBarTextColor）在代码层修掉；本迁移修的是颜色重合。
--
-- 取值依据（实测，见 E35）：
--   default-type: #9ca3af → #047857（墨绿）
--     ΔE76 对 #4b5563（默认类型）= 42.4 ✓ ≥20
--     ΔE76 对 #9ca3af（未分类）  = 42.6 ✓ ≥20
--     该色上白字对比度 = 5.48 ✓ ≥4.5
--
-- 幂等：只改「仍是出厂默认色」的兜底类型；用户若已把它改成别的颜色，第二次执行匹配 0 行。
-- 不碰用户自建类型：那些颜色是用户的选择，本迁移无权改。

UPDATE task_types SET color = '#047857'
 WHERE id = 'default-type' AND color = '#9ca3af';

INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (5, datetime('now'));
