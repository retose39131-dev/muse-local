# Muse Local v6 深度安全闭环、UI 原语对齐与架构重塑规格（Bootstrap Loop v6 Spec）

**Status:** ready-for-agent
**Skills:** .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/figure-it-out/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/domain-modeling/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/poteto-mode/SKILL.md, .agents/skills/poteto-mode/playbooks/autonomous-run.md, .agents/skills/poteto-mode/playbooks/visual-parity.md, .agents/skills/principle-build-the-lever/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-redesign-from-first-principles/SKILL.md, .agents/skills/principle-model-the-domain/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/principle-subtract-before-you-add/SKILL.md, .agents/skills/principle-test-behavior-not-implementation/SKILL.md, .agents/skills/principle-separate-before-serializing-shared-state/SKILL.md, .agents/skills/principle-make-operations-idempotent/SKILL.md

## Problem Statement

完成 `muse-bootstrap-v5` 后，独立跨模型双轴终审（Standards + Spec）与代码库架构测绘暴露了距离真实 Meta Muse（`https://muse.ai`）仍然存在的四类实质性差距：

1. **安全边界未完全闭环（最高优先级）**：
   - `RunTaintService` 仅驻留内存 `Map`，**Control Plane** 重启即丢污点；
   - `SentinelProxy` 的 HTTP/HTTPS/CONNECT 裁决路径未透传活跃 `runId` 与 `runTainted`（审计记录 `runId` 恒为 `null`），且 `browser_navigate` 属于 `tool` 类出站尚未接入污点降权——已读取私密数据的 **Run** 仍可能绕过 Tainted Egress；
   - `packages/shared/src/sentinel.ts` 中 `tainted_egress_requires_approval` 硬编码中文破坏统一 i18n 模板协议；`email-filter.ts` 漏匹配带连字符/空格分隔符或换行的 OTP，多封邮件脱敏汇总丢弃后续邮件 `notice`；
   - `packages/sandbox/src/a11y.ts` 依赖未公开 `page.ariaSnapshotJSON` 并静默吞错，且逐 `ref` 调用 `locator.evaluate` 在复杂页面形成 O(N) IPC 瓶颈。
2. **`shadcn/ui` 规范硬违规与真实 Muse 交互缺口**：
   - `StatusDrawer` 的 Radix `TabsPrimitive.Root` 缺少 `TabsPrimitive.Content` 导致 `aria-controls` 悬空，且 `Trigger` 额外挂 `onClick` 与 `onValueChange` 重复触发 `onTabChange`；`ModalDialog` 未拆分 `DialogPrimitive.Overlay` 且缺 `DialogPrimitive.Description`；`Tooltip` 每实例新建 `Provider`；
   - Shell 与聊天子组件仍存在手写 `mobile-menu-popover`、`bg-black/25`、手写 `fixed` Toast、重复 `animate-spin`、禁用词 `"conversation"`、跨日气泡不断组与 `"New activity"` 英文兜底；
   - Feed/Ideas/Goals 的 378px 停靠讨论栏把「忽略引用」错误绑定为 `onClose`（关闭整个面板），且首轮发送未把引用上下文注入新建 **Side Chat**，同时三视图重复 `dockDraft` 状态；
   - 全屏 `DocumentEditor` 缺少真实 Muse 左上角「打开并排聊天」切出 378px 停靠讨论栏的能力。
3. **剩余上帝文件与模块耦合瓶颈**：
   - 后端 `orchestrator.ts`（3,462 行）仍混杂 Thread CRUD、Takeover、Approval 协调与 RunDetail 投影；`settings-routes.ts`（642 行）聚合 8 域；`subagent-executor.ts`（695 行）存在 11 回调 Feature Envy；
   - 前端 6 个核心文件（`api.ts` 1,107、`markdown-content.tsx` 1,006、`settings-view.tsx` 885、`approval-card.tsx` 856、`assistant-drawer.tsx` 836、`task-detail-modal.tsx` 788）仍未按领域与展示/业务隔离原则完成模块化拆解。
4. **实机探针盲区**：
   - `scripts/verify-muse.mjs` 未断言 `consoleErrors.length === 0`，`feature.sandbox_a11y_snapshot` 直连 Sandbox RPC 绕过了 Control Plane 工具层，尚未端到端实机验证 Tainted Egress 审批、停靠讨论栏「忽略引用」、抽屉 Tabs 无障碍与全屏文档编辑器。

## Solution

以整体架构师统筹、远端 `root@192.168.101.225` Rex 会话 `muse-bootstrap-loop` 调度 `pi`（`opencode-go/deepseek-v4.1-flash`，`--thinking max`）按三波六切片推进，每张 Ticket 在隔离 worktree 内以 TDD 垂直切片交付，并通过 Three Brakes（Brake 1 确定性门禁含浏览器测试 → Brake 2 冷启动双轴审查 → Brake 3 本机实机验收 + Retro 自举锁死）：

- **Wave 1（Tickets #01–#02）**：闭环 Sentinel SQLite 污点持久化 / `SentinelProxy` / `browser_navigate` 出站降权、增强邮件过滤与单次 A11y 批量采集；清零全部 `shadcn/ui` 硬违规与 Shell/Chat 散落手写原语，补齐 378px 停靠讨论栏「忽略引用」与首轮引用上下文注入；并立即将对应新护栏编码入 `check-guardrails.mjs`。
- **Wave 2（Tickets #03–#04）**：完成 Control Plane 二期深模块拆解（`orchestrator.ts`、`subagent-executor.ts`、`settings-routes.ts`）与 Web 端 6 大文件（`api.ts`、`settings-view.tsx`、`assistant-drawer.tsx`、`approval-card.tsx`、`task-detail-modal.tsx`、`markdown-content.tsx`）模块化解耦，全面拉低 Ratchet 上限。
- **Wave 3（Tickets #05–#06）**：补齐真实 Muse 全屏 `DocumentEditor` 并排停靠讨论与防抖自动保存、升级 `verify-muse.mjs` 至 20+ 项全链路实机验证（含 `consoleErrors === 0` 门禁），最后执行 v6 Retro 复盘、以 `--strict-ratchet` 锁死全仓新基线并扩展下一批大文件监控。

## Implementation Decisions

- 严格遵守 `GLOSSARY.md`（Owner、Control Plane、Sandbox、Sentinel、Thread、Run、Routine、Takeover、Memory、Artifact、System File、Goal、Feed、Idea、Connector、Vault、Stand-in Token、Policy、Approval）与 `docs/adr/0001..0003`。
- 所有新发现的机械性缺陷必须在修复当张 Ticket 内同步编码为 `scripts/loop/check-guardrails.mjs` 规则，做到永不回退。
- 架构拆分严守“外部契约 100% 向后兼容”：不破坏既有 HTTP/WebSocket API、不破坏既有 `data-testid`、不破坏现有 500+ 单元测试与 80+ 浏览器测试。
- 每份 Spec、Ticket、Decision Log 与非 Merge Git Commit 必须携带真实存在的 `.agents/skills/...` 溯源路径。

## Testing Decisions

- **Control Plane Seam**：真实 SQLite（含重连实例化验证持久化）+ 真实 `SentinelProxy` 本地监听端口 + Fake `LlmGateway`，验证污点持久化、代理出站拦截、`browser_navigate` 降权、邮件脱敏与深模块路由/编排行为。
- **Sandbox Seam**：真实 Playwright Chromium + 复杂本地测试页，验证公开 API fallback、单次批量敏感字段遮蔽（password / OTP / `data-muse-sensitive`）与性能稳定。
- **Web Browser Seam**：`@vitest/browser-playwright` 真实渲染，验证 Radix Tabs/Dialog/Tooltip 无障碍语义、停靠讨论栏「忽略引用」与首轮上下文注入、全屏 `DocumentEditor` 并排讨论与拆解后的 5 大组件交互。
- **Live Verification Seam**：`pnpm run verify:muse` 隔离双进程（Control Plane + Sandbox + Playwright Chromium），0 pageErrors、0 consoleErrors，留存持久化报告与截图证据。

## Out of Scope

- 语音输入 / 录音 / 转写 / TTS / 播客生成。
- 顶栏「免费的 / 邀请」商业裂变按钮、云端钱包账单支付、电话代打、macOS 原生 Computer Use、Meta Poppy 协议、手机 GPS 围栏。
- 未经 Owner 指示的 `git push` 或修改 `main` 分支。
