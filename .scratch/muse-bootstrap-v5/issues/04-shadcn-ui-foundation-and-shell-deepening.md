# 04: 正式 shadcn/ui 底座初始化、Radix 原语迁移与前端大视图解耦

**What to build:** 按 `.agents/skills/shadcn/SKILL.md` 与 `AGENTS.md` 强制架构规范，在 `packages/web` 正式建立 `shadcn/ui` 工程配置（`components.json`）并引入标准 Radix UI 无障碍原语替换脆弱手写浮层/弹窗/菜单/开关/提示组件；同时按 `codebase-design` 拆解超千行的 `main-chat-view.tsx` 与 `shell.tsx`，严格维持展示组件与业务 hooks 隔离并拉紧前端 Ratchet 上限。

**Blocked by:** 01

**Status:** resolved

**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-subtract-before-you-add/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [ ] **正式 `shadcn/ui` 配置落位**：在 `packages/web/` 建立合规的 `components.json`（匹配 Vite + React 19 + Tailwind v4 + `src/styles.css` + `src/components/ui` + `lucide` 图标库 + Radix base），与现有路径别名及语义 CSS 变量一致。
- [ ] **核心交互原语升级为标准 Radix UI**：引入并落地 `@radix-ui/react-dialog`、`@radix-ui/react-popover`、`@radix-ui/react-dropdown-menu`、`@radix-ui/react-tooltip`、`@radix-ui/react-switch`、`@radix-ui/react-tabs` 等标准原语，升级 `ModalDialog`、`Switch`、`Tooltip`、`FloatingMenu` / `AnchoredPopover` 等核心公用组件，确保焦点陷阱、Escape 层级关闭、ARIA 角色与现有 `data-testid` 契约全部保持绿灯。
- [ ] **前端巨无霸视图拆解**：将 `main-chat-view.tsx`（1,416 行）拆分为职责清晰的子组件与编排 hooks（消息列表/气泡项、运行状态条、输入与斜杠命令区、侧栏/浏览器停靠容器，单文件 ≤ 650 行）；将 `shell.tsx`（1,119 行）拆解导航快捷键与视图路由编排（单文件 ≤ 650 行）。
- [ ] **严格隔离与护栏**：`components/ui/` 与 `components/common/` 零 `api.*` 调用、零 `space-x-*`/`space-y-*`、零非法 raw hex；同步收紧 `scripts/loop/ratchet-limits.json` 中前端文件上限。
- [ ] **测试与门禁全绿**：`pnpm typecheck`、`pnpm build`、`pnpm --filter @muse/web test`、`pnpm test:browser`、`pnpm run check:guardrails`、`pnpm run check:traceability` 全部通过。

## Verification Seams

- `@vitest/browser-playwright` 真实浏览器测试（弹窗 Escape/焦点陷阱、菜单选择、Switch 键盘切换、主聊天与 Shell 核心交互）。
- `pnpm run check:guardrails`（shadcn 规则、隔离规则与前端 Ratchet 行数上限）。

## Resolution
- [2026-12-26T20:28:12.512Z] Integrated at 886a5dd via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
