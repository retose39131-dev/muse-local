# 03: Control Plane 二期深模块拆解（Orchestrator、Subagent 与 Settings Routes）

**What to build:** 延续 v5 Ticket #02 的深模块架构治理，彻底化解 Control Plane 剩余的最大耦合热点：将 `orchestrator.ts`（3,462 行）按清晰职责边界拆分下沉至独立深模块并降至 `<= 1,800` 行，消除 `subagent-executor.ts` 的 11 回调 Feature Envy（降至 `<= 550` 行），并将聚合 8 域的 `settings-routes.ts`（642 行）拆分为高内聚领域路由子模块（主聚合文件 `<= 260` 行），同时收紧 `ratchet-limits.json`。

**Blocked by:** 01

**Status:** resolved

**Skills:** .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-redesign-from-first-principles/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/principle-test-behavior-not-implementation/SKILL.md, .agents/skills/code-review/SKILL.md

## Acceptance Criteria

- [x] **`orchestrator.ts` 深模块拆分（3,462 行 → ≤ 1,800 行）**：保持 `ChatOrchestrator` 全部对外公开方法签名、事件广播与数据库行为 100% 兼容，从中抽离至少 4 个高内聚、可独立理解与测试的深模块：
  - `packages/control-plane/src/chat/thread-store.ts`：Thread/Message CRUD、未读数、Reaction、ReplyPreview、QuickOption 选择、查询过滤与序列化；
  - `packages/control-plane/src/chat/takeover-controller.ts`：Browser Takeover 启动/结束、状态同步与暂停/恢复 waiter 生命周期；
  - `packages/control-plane/src/chat/approval-coordinator.ts`：Run 级 Approval 等待、裁决与预算放宽协调；
  - `packages/control-plane/src/chat/run-detail-projector.ts`：`listActivities` 与 `getRunDetail`（含子智能体步骤树、产物和状态聚合）只读视图投影。
- [x] **解耦 `subagent-executor.ts` Feature Envy（695 行 → ≤ 550 行）**：将散落传入的 11 个细粒度回调收敛为清晰的领域协作者接口（如共享 `threadStore` / `approvalCoordinator` / 紧凑 runtime context），减少跨对象数据窥探并保持并行子智能体行为零回归。
- [x] **按域拆解 `settings-routes.ts` Divergent Change（642 行 → ≤ 260 行）**：按真实领域拆分出独立子路由模块（例如 `llm-settings-routes.ts`、`browser-settings-routes.ts`、`data-controls-routes.ts`、`vault-routes.ts`），主 `settings-routes.ts` 仅保留轻量组合注册，保持全部 HTTP 路由路径、状态码与响应结构 100% 兼容。
- [x] **深模块行为测试**：新增 `packages/control-plane/test/ticket03-control-plane-deep-modules.test.ts`，在公开 Seam（真实 SQLite + HTTP / Orchestrator 接口）上验证拆解后的 Thread/Reaction/QuickOption、Takeover 协调、Approval 裁决与拆分后 Settings 子路由行为，且既有全部 Control Plane 测试套件零回归。
- [x] **Ratchet 同步收紧与全量门禁全绿**：同步更新 `scripts/loop/ratchet-limits.json` 中 `orchestrator.ts`、`subagent-executor.ts`、`settings-routes.ts` 的 `maxLines` 至实际新低值，并运行全量门禁（含 `pnpm test:browser`、`check:guardrails`、`check:traceability`）全绿。

## Verification Seams

- Control Plane 全量集成测试 + 新增 `ticket03-control-plane-deep-modules.test.ts`。
- `pnpm run check:guardrails` 验证文件行数 Ratchet 大幅收紧且无回归。

## Resolution
- [2026-12-27T00:23:46.684Z] Integrated at 47f9650 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
