# 32: 动态（Feed）、点子（Ideas）与目标（Goals）真实后端持久化与主动调度

**What to build:** 将动态（Feed）、点子（Ideas）与目标（Goals）彻底从前端硬编码与 `localStorage` 假状态迁移为真实的后端持久化、Agent 注入与自动调度联动。

**Blocked by:** 26: 全局视觉基线修复、术语统一与零漏译收口, 28: 文档编辑器无损 Markdown、全屏体验与右抽屉身份/邮箱真实化

**Status:** ready-for-agent

- [ ] 动态（Feed）真实化：将「动态版块说明」迁移至 Control Plane SQLite 持久化并注入 Agent / Routine 系统提示；将「点赞」与「删除」接入真实后端接口；移除正文上方常驻说明占位卡（保留齿轮弹窗编辑）；正文用 `MarkdownContent` 富文本渲染并展示来源/标签/媒体；补齐 `list_feed_posts` / `delete_feed_post` 工具；点击「讨论」与「我为何创建此内容」提供真实停靠侧栏对话或原因说明
- [ ] 点子（Ideas）真实化：新建持久化 `ideas` 数据表、REST API 与 Agent 工具，替换前端硬编码的 8 条英文模板；提供中文初始点子并支持 Agent 结合记忆与目标动态生成/刷新点子，「不感兴趣」持久化落库不再刷新复活；统一 768px 居中列宽
- [ ] 目标（Goals）调度联动与轻量交互：让 `checkInCron` 真正驱动自动 Routine 创建/更新与周期巡检，巡检结果可回写目标进展；补齐 `delete_goal` 工具；对齐 768px 内容列与整洁的 `…` 行操作菜单，点击分类打开轻量 `420×210`「立即开始」创建弹窗（可选展开高级 Cron 调度配置）
- [ ] 遵循 `AGENTS.md`（TDD、UI/Hook 隔离、双轴 Code Review）并通过单测与 `@vitest/browser-playwright` 浏览器测试
