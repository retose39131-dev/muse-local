# 04: Web 端剩余六大巨型文件模块化解耦与 `api.ts` 按域分层

**What to build:** 按 `AGENTS.md` 展示/业务逻辑严格隔离与 `codebase-design` 深模块原则，系统性拆解 `ratchet-limits.json` 中尚未治理的 6 个前端 788–1,107 行大文件（`lib/api.ts`、`settings-view.tsx`、`assistant-drawer.tsx`、`approval-card.tsx`、`task-detail-modal.tsx`、`markdown-content.tsx`），将每个文件压降至健康规模以下并保持 100% 外部 API / `data-testid` / 视觉行为兼容，同步收紧前端 Ratchet。

**Blocked by:** 02

**Status:** resolved

**Skills:** .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/principle-test-behavior-not-implementation/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [x] **`packages/web/src/lib/api.ts` 按域分层（1,107 行 → ≤ 260 行）**：抽取底层请求/错误模块（如 `lib/api/http.ts`）与领域客户端模块（如 `lib/api/chat.ts`、`lib/api/workspace.ts`、`lib/api/sentinel.ts`、`lib/api/settings.ts`、`lib/api/connectors.ts`、`lib/api/proactive.ts`），`lib/api.ts` 组合并重新导出完整 `api` 对象与全部既有类型，确保全站调用方与测试零修改即可编译运行。
- [x] **`settings-view.tsx` 拆解与 Hook 分离（885 行 → ≤ 450 行）**：拆离独立展示子面板与业务编排 Hook（如 `hooks/use-settings-controller.ts` 或按面板拆分模块），严守展示组件只接收 props、不直调 `api.*`。
- [x] **`assistant-drawer.tsx` 四 Tab 纯展示化（836 行 → ≤ 450 行）**：将「动态 / 批准 / 身份 / 邮箱」四个 Tab 拆分为独立展示组件（保持纯 props，不直调 `api.*`）并将数据加载/事件订阅收口至 Hook，保留所有既有 `data-testid` 与 360px 布局。
- [x] **`approval-card.tsx` 模块化（856 行 → ≤ 450 行）**：拆出参数详情预览、敏感写风险卡与 5 档授权操作条子组件/格式化辅助，保持完整交互与无障碍语义。
- [x] **`task-detail-modal.tsx` 双栏模块化（788 行 → ≤ 450 行）**：拆出左栏步骤时间线与右栏成果/实时浏览器视图子组件，并将实时刷新/数据编排下沉至独立 Hook，保留 960×646 `squircle-32` 布局与所有既有测试契约。
- [x] **`markdown-content.tsx` 分层（1,006 行 → ≤ 500 行）**：按解析/代码块/表格/媒体渲染分层（放入 `components/ui/markdown/` 或 `lib/markdown/`），严守 `components/ui/` 纯展示无业务副作用隔离护栏。
- [x] **浏览器行为测试与 Ratchet 同步收紧**：新增 `packages/web/src/test/ticket04-web-modular-boundaries.browser.test.tsx` 验证拆解后的 `AssistantDrawer` 四 Tab 切换、`TaskDetailModal` 双栏展示、`ApprovalCard` 5 档交互与 `SettingsView` 面板切换；同步更新 `scripts/loop/ratchet-limits.json` 全部 6 个文件的新低 `maxLines`；全量门禁（含 `pnpm test:browser`）全绿。

## Verification Seams

- Web 全部单元测试 + `@vitest/browser-playwright` 浏览器测试（含新增 `ticket04-web-modular-boundaries.browser.test.tsx`）。
- `pnpm run check:guardrails`（验证 6 个前端文件全部达标且无任何 `[isolation]` / `[shadcn]` 违规）。

## Resolution
- [2026-12-27T00:56:55.764Z] Integrated at 4494dd4 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
