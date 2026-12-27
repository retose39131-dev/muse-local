# 05: 全屏系统文件编辑器并排讨论对齐与全链路实机验证升级

**What to build:** 对齐真实 Muse §3.5 全屏文档编辑器（`DocumentEditor`）的核心交互体验（左上「打开并排聊天」真实切出 378px 停靠讨论栏边改系统文件边与 Muse 讨论、防抖自动保存 + ⌘S 协同），并全面升级 `scripts/verify-muse.mjs` 与 `.agents/skills/verify-muse/` 填平 v5 终审暴露的 4 类实机验证盲区（严格断言 `consoleErrors === 0`、经 Control Plane 链路验证 Sandbox A11y、端到端 Tainted Egress 审批、停靠讨论栏「忽略引用」与抽屉 Tabs 无障碍及全屏编辑器实机旅程）。

**Blocked by:** 01, 02, 04

**Status:** resolved

**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-mode/playbooks/visual-parity.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [x] **全屏 `DocumentEditor` 并排讨论对齐真实 Muse §3.5**：
  - 在 `packages/web/src/components/common/document-editor.tsx` 顶部 60px 工具栏左侧补齐真实的「打开并排聊天」按钮（`aria-label` 与 `data-testid="document-toggle-side-chat"`），并在系统文件编辑宿主视图（`SystemFilesBrowser` / `LibraryView` / 抽屉身份直达路径）中接入共享 `useDockedDiscussion` + `DockedDiscussionPane`，点击可平滑切出/收起 378px 左侧停靠讨论栏（引用当前系统文件名与摘要，不关闭编辑器，不丢失未保存草稿）；
  - 为系统文件编辑增加安全防抖自动保存（或在编辑后经防抖自动触发 `onSave` 同时兼容手动 ⌘S 与显式状态提示「未保存 / 正在保存… / 已保存」），保持无损 Markdown 往返（代码块、表格、引用、链接零丢失）。
- [x] **升级 `scripts/verify-muse.mjs` 填平端到端实机盲区**：
  - `runtime.no_page_errors` 必须同时严格断言 `pageErrors.length === 0 && consoleErrors.length === 0`（清零所有前端 console error，包括任何 Radix 无障碍警告或 4xx 噪音）；
  - 在 `scripts/loop/check-guardrails.mjs` 中新增 `[verify-console]` 规则，确保 `scripts/verify-muse.mjs` 永不弱化 `consoleErrors.length === 0` 断言；
  - 扩展 `scripts/verify-muse.mjs` 新增实机检查项（全部留存 `report.json` 与截图）：
    1. `feature.control_plane_sandbox_a11y`：验证 Control Plane 已连接隔离 Sandbox 且 A11y 快照正确遮蔽密码字段（同时保留底层 Sandbox RPC 探针）；
    2. `feature.tainted_egress_approval`：验证 Run 级 Tainted Egress 策略/审批与中文审计日志端到端生效；
    3. `feature.drawer_tabs_a11y`：验证真实运行中的右抽屉 4 个 Radix Tab 点击切换无悬空 `aria-controls` 且面板内容真实切换；
    4. `feature.docked_discussion_ignore_quote`：在真实页面点击停靠讨论栏「忽略引用」后，验证引用条消失而 378px 讨论栏保持打开且输入框可用；
    5. `feature.document_editor_fullscreen`：进入系统文件全屏编辑器，验证 60px 工具栏、「打开并排聊天」切出 378px 停靠讨论栏与更多操作菜单。
- [x] **同步更新 `.agents/skills/verify-muse/` 导航与操作手册**：将新增的实机检查 ID、选择器与旅程记录回 `.agents/skills/verify-muse/SKILL.md` 及 `features/*.md`。
- [x] **浏览器测试 + 隔离实机探针全绿**：新增 `packages/web/src/test/ticket05-document-editor-parity.browser.test.tsx`；在 worktree 内实际运行 `pnpm build && pnpm test && pnpm test:browser && pnpm run verify:muse && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v6` 全部通过（`verify:muse` 0 failed、0 pageErrors、0 consoleErrors）。

## Verification Seams

- `@vitest/browser-playwright`：`ticket05-document-editor-parity.browser.test.tsx`（全屏编辑器切出 378px 并排讨论栏、防抖自动保存与无损 Markdown 往返）。
- Live Harness：`pnpm run verify:muse` 隔离双进程全链路实机验证报告与截图。
- `pnpm run check:guardrails`（验证新增 `[verify-console]` 护栏）。

## Resolution
- [2026-12-27T01:42:51.146Z] Integrated at 9f1238b via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
