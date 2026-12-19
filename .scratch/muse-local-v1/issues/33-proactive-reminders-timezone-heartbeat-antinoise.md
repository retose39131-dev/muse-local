# 33: Proactive 主动调度升级：一次性提醒、用户时区、Heartbeat 精准化与防打扰门控

**What to build:** 补齐个人助理主动推进能力的核心缺口：支持一次性定时提醒（对应右抽屉铃铛图标与「一次」标签）与用户本地时区、让 Heartbeat 精准执行复选框清单并持久化调度，同时在通知引擎落地防打扰静默与去重门控。

**Blocked by:** 27: Sentinel 5 级审批、安全凭证存储空间（网址/账号/密码）与浏览器/权限设置后端真正落地, 32: 动态（Feed）、点子（Ideas）与目标（Goals）真实后端持久化与主动调度

**Status:** ready-for-agent

- [ ] 一次性提醒（One-shot Reminder）与本地时区支持：扩展 Routine 模型支持一次性 `runAt` 触发（执行后自动标记完成，不重复触发），提供对应的内置工具、REST API 与 UI 展示（配合右抽屉铃铛图标与「一次」标签）；新增 Owner IANA 本地时区配置（如 `Asia/Shanghai`），使 Cron 与一次性提醒全部按本地时间计算与展示，不再仅限 UTC
- [ ] Heartbeat 精准化与可配置持久化：仅解析 `HEARTBEAT.md` 中的显式复选框清单项（`- [ ] ...`），避免普通说明文字误触发空跑；将 `nextCheckAt`、巡检间隔与开关持久化至 SQLite 并在设置中可配，区分 Heartbeat 与普通对话 Run 记录
- [ ] 防打扰（Anti-noise）通知门控：在通知引擎层实现实质进展判定（空进展/静默标记不推送）、可配置静默时段与短时去重合并窗口，避免周期巡检与后台任务刷屏打扰主人；支持从预定任务快捷发起修改草稿或内联编辑
- [ ] 遵循 `AGENTS.md`（TDD、UI/Hook 隔离、双轴 Code Review）并通过单测与 `@vitest/browser-playwright` 浏览器测试
