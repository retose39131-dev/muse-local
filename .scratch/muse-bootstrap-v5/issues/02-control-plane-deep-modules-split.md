# 02: Control Plane 深模块拆分（HTTP 路由模块化与编排器解耦）

**What to build:** 按 `codebase-design` 与 `improve-codebase-architecture` 原则拆解 Control Plane 最大的两处架构债：将 3,360 行的 HTTP 应用入口拆分为按领域组织的 Hono 子路由模块，并从 5,555 行的聊天编排器剥离高内聚深模块（斜杠命令引擎、上下文压缩器、活动摘要器、子智能体执行器），在 100% 保持外部 REST/WebSocket 与行为测试契约不变的前提下显著降低阅读负载并收紧 Ratchet 上限。

**Blocked by:** 01

**Status:** resolved

**Skills:** .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/principle-model-the-domain/SKILL.md, .agents/skills/principle-foundational-thinking/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/software-factory/SKILL.md

## Acceptance Criteria

- [ ] **HTTP 路由按领域拆分**：`packages/control-plane/src/app.ts` 拆分为清晰的领域路由注册模块（如认证/会话/Passkey、聊天/线程/活动、沙箱/系统文件、Sentinel/策略/审批/凭证、连接器/MCP、工作台 Feed/Goals/Ideas/Artifacts/Memory/Routines、设置/数据控制/通知），`app.ts` 收敛为组装根且行数 ≤ 800 行。
- [ ] **ChatOrchestrator 深模块剥离**：从 `packages/control-plane/src/chat/orchestrator.ts` 抽取至少 4 个独立且边界清晰的深模块（斜杠命令执行、上下文压缩、活动标题/摘要提炼、子智能体并发执行与状态跟踪），每个模块具备清晰接口且无循环依赖，`orchestrator.ts` 行数显著缩减（≤ 3,500 行，净减 ≥ 2,000 行）。
- [ ] **零行为回归**：全部既有 `@muse/control-plane` 测试不修改断言意图即 100% 通过，且为新抽离深模块的公开接口补充针对性的行为测试。
- [ ] **收紧 Ratchet 上限**：同步更新 `scripts/loop/ratchet-limits.json` 中 `app.ts` 与 `orchestrator.ts` 的上限值，通过 `pnpm run check:guardrails` 锁死防反弹。
- [ ] **门禁全绿**：`pnpm typecheck`、`pnpm build`、`pnpm test`、`pnpm run check:guardrails`、`pnpm run check:traceability` 全通过，commit 携带有效 `Skills:` trailer。

## Verification Seams

- `createControlPlane` 公开 HTTP/WebSocket 接口与全量 `@muse/control-plane` 集成测试。
- 新抽离深模块的公开模块接口行为测试。
- `pnpm run check:guardrails`（校验拆分后的 Ratchet 行数上限）。

## Resolution
- [2026-12-26T18:13:50.637Z] Integrated at b3e2703 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
