# 02: shadcn/ui 硬违规清零与 378px 停靠讨论栏完整体验对齐

**What to build:** 清零 v5 跨模型终审发现的全部前端 Standards 硬违规与 T05 停靠讨论栏缺失行为：修复 `StatusDrawer` Radix `Tabs` 语义残缺与重复回调、升级 `ModalDialog`（拆分 `Overlay` 与内置 `Description`）与全局单 `TooltipProvider`、用公用组件替换 Shell 与 Chat 中散落的手写浮层/Toast/加载圈、修正禁用术语与跨日气泡分组，并完整实现 378px 停靠讨论栏的「忽略引用」与首轮引用上下文注入，最后将 Radix `Tabs`/`Dialog` 机械规则编码入 `check-guardrails.mjs`。

**Blocked by:** None (can start immediately)

**Status:** resolved

**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/shadcn/rules/composition.md, .agents/skills/shadcn/rules/styling.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/poteto-mode/playbooks/visual-parity.md, .agents/skills/domain-modeling/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [x] **`StatusDrawer` Radix `Tabs` 完整语义与单次回调**：重构 `packages/web/src/components/common/status-drawer.tsx`，使用 `TabsPrimitive.Root` 包裹 Tab 栏与内容区，渲染匹配的 `TabsPrimitive.Content`（使每个 `TabsPrimitive.Trigger` 的 `aria-controls` 均指向真实存在的 `role="tabpanel"`），并移除 Trigger 上与 `onValueChange` 重复的 `onClick`，保证点击切换 Tab 时 `onTabChange` 仅触发一次。
- [x] **`ModalDialog` 与 `Tooltip` 原语合规**：`packages/web/src/components/ui/modal-dialog.tsx` 显式拆分 `DialogPrimitive.Overlay` 与 `DialogPrimitive.Content`，并内置 `DialogPrimitive.Description`（支持 `description` prop，缺省提供 `sr-only` 语义描述消除 Radix 无障碍警告）；`packages/web/src/components/ui/tooltip.tsx` 移除每实例独立 `TooltipPrimitive.Provider`，由应用根层统一提供单 `TooltipProvider`（导出 `TooltipProvider` 供根组件与独立单测复用）。
- [x] **Shell / Chat 手写原语与术语收口**：
  - `packages/web/src/components/shell/shell-mobile-chrome.tsx` 改用公用 `FloatingMenu` 替换手写 `mobile-menu-popover`（移除手写 `z-50` 与 raw shadow）；
  - `packages/web/src/components/shell/shell-diagnostics-modal.tsx` 复用标准 `ModalDialog` 语义遮罩与头部结构，移除 raw `bg-black/25`；
  - `packages/web/src/components/shell/shell-rail.tsx` 手写 `fixed` Toast 抽离/复用统一反馈组件；
  - `packages/web/src/components/views/main-chat/chat-composer-dock.tsx` 及同层重复手写 `animate-spin` 统一复用 `components/ui/spinner.tsx`；
  - `packages/web/src/components/views/main-chat/chat-empty-state.tsx` 去除 `GLOSSARY.md` 禁用词 `"conversation"`，统一使用 Thread / 「对话」；
  - `packages/web/src/components/views/main-chat/chat-message-list.tsx` 连续消息气泡分组在跨日 `DateSeparator` 边界正确断组；
  - `packages/web/src/components/views/main-chat/chat-message-bubble.tsx` 复用共享 `menuPositionFromTrigger`；清理 `packages/web/src/components/views/feed-view.tsx` 未使用参数 `_props`；
  - `packages/control-plane/src/chat/activity-summarizer.ts` 空活动极端兜底不再硬编码英文 `"New activity"`。
- [x] **378px 停靠讨论栏完整体验（对齐真实 Muse `28-feed-discussion.png`）**：
  - `useDockedDiscussion` 与 `DockedDiscussionPane` 增加独立的 `quoteDismissed` / `dismissQuote()` 状态：点击「忽略引用」（`dock-ignore-quote`）仅隐藏顶部引用条，**不关闭** 378px 停靠讨论栏，用户仍可继续在同一 Side Thread 发消息；
  - 未忽略引用时，在新建 Side Thread 首次发送消息自动将引用目标的标题与摘要上下文结构化附带入首轮消息上下文，使 Muse 清楚当前讨论对象；
  - 将 Feed / Ideas / Goals 三视图重复的 `dockDraft` 状态与提交闭包收口进 `useDockedDiscussion`（消除三处 Duplicated Code）；
  - `ChatDockPane` 在桌面端增加流畅宽度过渡（保持 `378px` 实测宽度与 Flex 兄弟列重排，保留 `data-testid="chat-dock-pane"`）。
- [x] **机械护栏升级**：在 `scripts/loop/check-guardrails.mjs` 中新增 `[shadcn-tabs]`（验证 Radix `TabsPrimitive.Root` 配套 `TabsPrimitive.Content` 且 Trigger 无重复 `onTabChange` `onClick`）与 `[shadcn-dialog]`（验证 `ModalDialog` 含 `DialogPrimitive.Overlay` 与 `DialogPrimitive.Description`），同步更新 `ratchet-limits.json` 若有受控文件缩减。
- [x] **浏览器行为测试与全量门禁全绿**：新增 `packages/web/src/test/ticket02-ui-parity-closure.browser.test.tsx` 覆盖上述全部真实浏览器交互与无障碍断言，全量门禁（含 `pnpm test:browser`）全部通过。

## Verification Seams

- `@vitest/browser-playwright` 真实浏览器测试（`StatusDrawer` Tabs `aria-controls` & 单次回调、`DockedDiscussionPane` 忽略引用不关栏 + 首轮引用上下文注入、跨日气泡断组、Shell 移动端菜单 `FloatingMenu` + Escape）。
- `pnpm run check:guardrails`（验证新增 `[shadcn-tabs]` 与 `[shadcn-dialog]` 护栏生效）。

## Resolution
- [2026-12-26T23:42:31.903Z] Integrated at 8eccd46 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
