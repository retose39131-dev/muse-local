# Ticket #03: Control Plane 3-Engine Deep Decomposition & `run-queue-manager.ts` Enqueue Deduplication

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks three backend Control Plane targets for v11 (`ownerTicket: "11"`):
- `packages/control-plane/src/connectors/google-oauth.ts` (544 lines -> target `<= 360`)
- `packages/control-plane/src/notifications/store.ts` (520 lines -> target `<= 340`)
- `packages/control-plane/src/chat/tool-execution.ts` (517 lines -> target `<= 340`)

In addition, `packages/control-plane/src/chat/run-queue-manager.ts` (673 lines) duplicates the full owner-message insertion + `runs` row creation + `threadUpdated`/`thread.message.created`/`run.updated` broadcast + `scheduleRun` pipeline three times across `sendOwnerMessage`, `startRoutineRun`, and `startHeartbeatRun`.

## Implementation Scope

1. **Decompose `packages/control-plane/src/connectors/google-oauth.ts` (`544 -> <= 340`)**
   - Extract a cohesive persistence deep module `packages/control-plane/src/connectors/google-oauth-store.ts` owning Vault credential/token reads & writes, `connector_connections` lookup/upsert/disconnect/reauth-state persistence, and `connector_oauth_states` creation/consumption/expiry pruning.
   - Keep `GoogleOAuthSession`, `ConnectorError`, `ConnectionRow`, `GoogleOAuthApi`, and `GoogleOAuthSessionOptions` exported from `google-oauth.ts` with 100% public compatibility, preserving the `refreshInFlight` single-flight refresh lock and zero circular ESM imports.
2. **Decompose `packages/control-plane/src/notifications/store.ts` (`520 -> <= 320`)**
   - Extract `packages/control-plane/src/notifications/push-subscription-store.ts` (push subscription CRUD, unsubscribe, success/failure timestamps) and `packages/control-plane/src/notifications/webhook-store.ts` (webhook CRUD and encrypted Vault header storage/redaction).
   - Keep `NotificationStore`, `NotificationLogInput`, and `NotificationStoreOptions` as the clean facade in `notifications/store.ts` with zero breaking caller changes and zero circular imports.
3. **Decompose `packages/control-plane/src/chat/tool-execution.ts` (`517 -> <= 320`)**
   - Extract `packages/control-plane/src/chat/tool-message-store.ts` owning tool-result message persistence (`insertToolResultMessage`, `recordToolResultMessage`), `persistPresentedOptions`, and step-finalization payload helpers.
   - Keep `ToolExecutionService`, `ToolExecutionOutcome`, and `ToolExecutionServiceOptions` in `chat/tool-execution.ts` with 100% public compatibility, and keep the untrusted tool scanning / fencing / taint / security-audit coordination (`isUntrustedOutputTool(`, `detectPromptInjection(`, `wrapUntrustedToolOutput(`, `prompt_injection_detected`, `this.audit.append(`) directly wired in `tool-execution.ts` so `[sentinel-prompt-injection]` stays strictly satisfied without weakening any guardrail.
4. **Deduplicate Run Enqueueing in `packages/control-plane/src/chat/run-queue-manager.ts` (`673 -> <= 490`)**
   - Consolidate the repeated owner-message insert + `runs` insert + thread/message/run broadcast + `scheduleRun` pipeline shared by `sendOwnerMessage`, `startRoutineRun`, and `startHeartbeatRun` into a single cohesive internal `enqueueRun(...)` helper (preserving exact `title`, `runKind`, `routineId`, `replyToMessageId`, `attachmentIds`, and `provisionalSideTitle` semantics).
5. **Tighten Ratchet Baselines & Add Behavioral Unit Tests**
   - Update `maxLines` in `scripts/loop/ratchet-limits.json` for `google-oauth.ts`, `notifications/store.ts`, and `chat/tool-execution.ts` to their new exact `countLines()` values (`<= 340`, `<= 320`, `<= 320`).
   - Add `packages/control-plane/test/ticket03-v11-backend-modules.test.ts` testing public seams across all four refactored modules:
     - `GoogleOAuthSession` concurrent single-flight refresh, state expiry/replay rejection, and 401 retry -> `needs_reauth`.
     - `NotificationStore` push subscription lifecycle, webhook Vault header encryption/update/cleanup, and log filtering.
     - `ToolExecutionService` untrusted output fencing + security audit + taint escalation on both success and thrown error paths, plus `presentedOptions` persistence.
     - `RunQueueManager` chat, routine, and heartbeat enqueue paths plus active-run steering behavior.

## Acceptance Criteria

- [x] Line counts meet targets with exact updated `maxLines` in `scripts/loop/ratchet-limits.json`: `google-oauth.ts <= 340`, `notifications/store.ts <= 320`, `tool-execution.ts <= 320`, and `run-queue-manager.ts <= 490`.
- [x] Zero breaking export removals and zero circular ESM imports among extracted modules.
- [x] `[sentinel-prompt-injection]` and all other guards in `check:guardrails` pass unchanged.
- [x] `packages/control-plane/test/ticket03-v11-backend-modules.test.ts` verifies all four seams through public APIs; all Brake 1 gates pass.

## Resolution
- [2026-12-28T04:42:42.547Z] Integrated at 8e319ef via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
