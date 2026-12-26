# 05: 真实 Muse 1:1 视觉与核心交互对齐（Visual Parity）

**What to build:** 对标 `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` 与 61 张真机 `muse.ai` 实拍截图，完成高感知界面的视觉与交互对齐：实现 Feed/Ideas/Goals 378px 左侧停靠讨论栏与主区弹性重排、收口 Main Chat 分组气泡/Quick Options/玻璃态输入栏/浮动头像、打磨 Right Status Drawer 与 TaskDetail 细节，并通过 `verify-muse` 产出桌面 1440×710 与移动 390×844 的实拍证据与 computed-style 审计报告。

**Blocked by:** 04

**Status:** resolved

**Skills:** .agents/skills/poteto-mode/playbooks/visual-parity.md, .agents/skills/shadcn/SKILL.md, .agents/skills/principle-experience-first/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/create-verification-skill/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [ ] **378px 左侧停靠讨论栏（Docked Discussion Pane）**：在 Feed、Ideas 或 Goals 点击「讨论」时，在左侧 Rail 与主内容之间以弹性列滑出 378px 停靠讨论栏（主内容随之平滑重排而非遮挡），顶部展示「正在回复 Muse」与结构化引用摘要及忽略按钮，关闭后恢复主区全宽居中。
- [ ] **Main Chat 视觉细节对齐**：同组连续气泡应用 `min(22px, 60%)` 与组尾 `6px` 收缩圆角；助手气泡 `#e9eaeb`、用户气泡 `#b8dbfe`（暗色同步走语义 token）；Quick Options 未选为 1px 虚线、选中为 2px 实线主文本色 + 圆形对勾；悬浮 Composer 严格对齐 `768px` 主列宽、`32px` 胶囊圆角与毛玻璃阴影。
- [ ] **Right Status Drawer & TaskDetail 对齐**：360px Flex 兄弟列、302px 头部与 128px 头像、4 等分滑块 Tab、40×40 预定任务/活动行与简洁中文 AI 摘要、批准记录展开等宽参数代码块、正方形渐变 SOUL/MEMORY 卡片点击直达全屏编辑器；TaskDetail 稳定为 `960×646` `squircle-32` 双栏布局。
- [ ] **实机验证与视觉证据**：新增/更新 `@vitest/browser-playwright` 视觉与交互测试（覆盖桌面 1440×710、暗色模式与移动 390×844 无横向溢出），运行 `pnpm run verify:muse` 生成真实截图与 computed-style 报告并验证零回归。
- [ ] **门禁全绿**：全仓 `typecheck / build / test / test:browser / check:guardrails / check:traceability` 全绿。

## Verification Seams

- `@vitest/browser-playwright`（停靠讨论栏几何与重排、分组气泡圆角、Quick Options 选中态、Drawer/TaskDetail 尺寸与暗色模式）。
- `scripts/verify-muse.mjs` 实机浏览器驱动与 computed-style 对标输出。

## Resolution
- [2026-12-26T21:10:51.595Z] Integrated at 71ca6ff via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
