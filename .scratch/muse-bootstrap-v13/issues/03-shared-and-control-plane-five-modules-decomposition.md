# Ticket #03: Shared & Control Plane Five-Module Deep Decomposition (v13 Ratchet Targets)

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks 5 onboarded shared/backend v13 targets (`ownerTicket: "13"`, 458–519 lines each):
1. `packages/shared/src/sandbox-rpc.ts` (503 -> target <= 380)
2. `packages/shared/src/sentinel.ts` (519 -> target <= 400)
3. `packages/control-plane/src/chat/run-queue-manager.ts` (487 -> target <= 360)
4. `packages/control-plane/src/http/routes/connectors-routes.ts` (458 -> target <= 340)
5. `packages/control-plane/src/llm/gateway.ts` (458 -> target <= 340)

Decomposing them along clean deep-module seams reduces reader load while preserving 100% of existing exported types, schemas, functions, classes, and guardrail invariants.

## Implementation Scope

1. **Decompose `packages/shared/src/sandbox-rpc.ts` (target `<= 350` lines)**
   - Extract cohesive RPC result/response/API interfaces into `packages/shared/src/sandbox-rpc-types.ts` (and/or request Zod schemas into `sandbox-rpc-schemas.ts`), re-exporting every single symbol from `packages/shared/src/sandbox-rpc.ts` with zero breaking changes.
2. **Decompose `packages/shared/src/sentinel.ts` (target `<= 360` lines)**
   - Extract Sentinel reason codes, English templates, and `formatSentinelReason()` into `packages/shared/src/sentinel-reasons.ts` (and/or policy/passthrough/stand-in DTOs into `sentinel-types.ts`), re-exporting every single symbol from `packages/shared/src/sentinel.ts`.
   - **Guardrail compatibility note**: verify `[i18n-sentinel]`, `[sentinel-prompt-injection]`, `[sentinel-audit-filter]`, and `[sentinel-simulator]` in `scripts/loop/check-guardrails.mjs` — keep any symbol declarations checked directly against `packages/shared/src/sentinel.ts` (such as `SENTINEL_REASON_CODES`, `SENTINEL_REASON_TEMPLATES`, `AUDIT_SOURCES`, `AuditLogSummaryDto`, `SENTINEL_SIMULATE_TAINT_MODES`, `sentinelSimulateRequestSchema`) in `sentinel.ts` (or update the corresponding guard cleanly if a dedicated leaf module is checked) so `check:guardrails` passes with zero weakened checks!
3. **Decompose `packages/control-plane/src/chat/run-queue-manager.ts` (target `<= 345` lines)**
   - Extract Run lifecycle state transitions & steering consumption (`stopRun`, `markRunBudgetExceeded`, `failRun`, `consumePendingSteering`, `updateRunStatusPhrase`) into a sibling leaf module `packages/control-plane/src/chat/run-lifecycle-ops.ts`, leaving `RunQueueManager` focused on queue scheduling, enqueue coordination, AbortController lifecycle, and terminal listeners.
4. **Decompose `packages/control-plane/src/http/routes/connectors-routes.ts` (target `<= 320` lines)**
   - Split Google Workspace routes + Gmail/Calendar projection helpers (`packages/control-plane/src/http/routes/google-connector-routes.ts`) and MCP connector routes (`packages/control-plane/src/http/routes/mcp-connector-routes.ts`), keeping `registerConnectorRoutes` in `connectors-routes.ts` as a thin composition root.
   - **Guardrail compatibility note**: verify `[gmail-sanitize]` and `[calendar-agenda]` in `scripts/loop/check-guardrails.mjs` (they inspect `connectors-routes.ts` for route strings & `sanitizeCalendarEvent(`; if Google routes move to `google-connector-routes.ts`, update those checks to inspect both `connectors-routes.ts` and `google-connector-routes.ts` rather than weakening the invariant!).
5. **Decompose `packages/control-plane/src/llm/gateway.ts` (target `<= 320` lines)**
   - Extract message/tool/reasoning conversion helpers (`normalizeArguments`, `toModelMessages`, `toToolSet`, `extractRawReasoningText`, `llmContentText`) into a pure leaf module `packages/control-plane/src/llm/llm-message-adapter.ts`, keeping `CloudLlmGateway` and `createAbortError` in `gateway.ts` while re-exporting all previously exported symbols.
6. **Tighten Ratchet Limits (`scripts/loop/ratchet-limits.json`)**
   - Update `maxLines` to exact current `countLines()` values for all 5 decomposed files, each strictly at or below its `targetLines` (`380`, `400`, `360`, `340`, `340`).
7. **Behavior Tests (TDD Red -> Green)**
   - Add `packages/control-plane/test/ticket03-v13-backend-modules.test.ts` testing:
     - All re-exported `@muse/shared` sandbox RPC & sentinel schemas/helpers;
     - `RunQueueManager` stop/pause/cancel, steering consumption, budget-exceeded transition, and terminal listener notifications;
     - `registerConnectorRoutes` Google + MCP route registration and Gmail/Calendar redaction preservation;
     - `llm-message-adapter.ts` conversion of multi-part content, tool calls/results, and reasoning extraction (`extractRawReasoningText`);
     - Static import-graph check confirming zero circular ESM imports among all extracted modules.

## Acceptance Criteria

- [x] All 5 target files are decomposed with zero breaking export removals and zero circular ESM imports, meeting exact targets: `sandbox-rpc.ts <= 380`, `sentinel.ts <= 400`, `run-queue-manager.ts <= 360`, `connectors-routes.ts <= 340`, `gateway.ts <= 340`.
- [x] `scripts/loop/ratchet-limits.json` `maxLines` entries for all 5 files are tightened and `pnpm run check:guardrails` passes with full security invariants intact.
- [x] New behavior tests in `packages/control-plane/test/ticket03-v13-backend-modules.test.ts` and all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T11:46:13.775Z] Integrated at 69684dc via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
