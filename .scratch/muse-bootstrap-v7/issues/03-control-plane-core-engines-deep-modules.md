# Ticket #03: Control Plane Core Engines Deep-Module Decomposition

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks the next three largest Control Plane monoliths:
1. `packages/control-plane/src/sentinel/proxy.ts` (`1,580` lines) — mixes HTTP header normalization/sanitization, Stand-in Token validation/substitution, upstream HTTP/HTTPS forwarding, approval lifecycle, and CONNECT/MITM orchestration.
2. `packages/control-plane/src/notifications/service.ts` (`1,328` lines) — mixes quiet-hours/timezone/dedup Anti-noise gating, deep-link/template payload building, Web Push + Webhook delivery, and CRUD persistence.
3. `packages/control-plane/src/sandbox/browser-tools.ts` (`906` lines) — mixes Zod argument schemas + `LlmToolDefinition` declarations, A11y snapshot flattening/formatting, and 11 browser tool handlers.

In addition, v6 Retro logged two low-severity orchestration smells:
- `orchestrator.ts` `stopRun()` re-inlines pending approval cancellation already owned by `ApprovalCoordinator.cancelPendingForRun`.
- `system-routes.ts` imports `buildAssistantStatus` from `assistant-settings-routes.ts` (cross-route coupling).

## Deep Module Decomposition Plan

1. **Decompose `packages/control-plane/src/sentinel/proxy.ts` (`<= 750` lines)**
   - Extract deep, cohesive modules under `packages/control-plane/src/sentinel/`:
     - `proxy-headers.ts`: `HeaderMap`, `RUN_ID_HEADER`, `stripControlHeaders`, `toHeaderMapIncoming`, `toHeaderMapRecord`, `extractHeaderValue`, `isBrowserRequest`, `detectClient`, `sanitizeHeadersForAudit`, `buildAuditParams`, `normalizeOutgoingHeaders`, `filterResponseHeaders`, `formatHostForUrl`, `parseAuthority`, `readRequestBody`, `sendJsonResponse`, `sendRawSocketResponse`, `BodyTooLargeError`.
     - `proxy-standin.ts`: `extractStandInTokens`, `replaceStandInTokens`, `StandInValidation`, and pure/service-backed `validateStandInTokens()` + `substituteStandInTokens()`.
     - `proxy-forwarder.ts`: upstream HTTP/HTTPS request forwarding (`forwardHttp`), TLS options handling, and response piping/error translation.
     - Keep `proxy-run-auth.ts` (from Ticket #01) cleanly integrated.
   - Keep `SentinelProxy` public constructor, methods, and exported types (`SentinelProxy`, `SentinelProxyOptions`, `SentinelProxyAddress`, `resolveProxyActiveRunId`, etc.) 100% backwards-compatible.
   - Ensure `[sentinel-proxy]`, `[sentinel-loopback]`, and `[sentinel-per-run-proxy]` guardrails all pass.
2. **Decompose `packages/control-plane/src/notifications/service.ts` (`<= 650` lines)**
   - Extract deep, independently testable modules under `packages/control-plane/src/notifications/`:
     - `anti-noise.ts`: `parseClockMinutes`, `clockMinutesInZone`, `isWithinQuietHours`, `isNoActionSummary`, dedup key/cooldown window tracker (`AntiNoiseGate`).
     - `payload-builder.ts`: `buildThreadDeepLink`, `buildApprovalDeepLink`, `interpolateTemplate`, `webhookCompatibleBody`, `defaultWebhookBody`, `buildNotificationPayload`, and DTO mappers.
     - `delivery.ts`: Web Push (`deliverPush`) and Webhook (`deliverWebhook`) transport executors with timeout/error classification.
   - `NotificationService` stays the single public facade preserving all existing methods and exports.
3. **Decompose `packages/control-plane/src/sandbox/browser-tools.ts` (`<= 450` lines)**
   - Extract modules under `packages/control-plane/src/sandbox/`:
     - `browser-tool-schemas.ts`: `BrowserToolName`, Zod argument schemas, and `BROWSER_TOOL_DEFINITIONS` (`LlmToolDefinition[]`).
     - `browser-snapshot-format.ts`: `flattenAccessibilityElements`, `formatSnapshot`, `describeError`, and snapshot truncation helpers.
     - `browser-tool-handlers.ts`: focused tool execution handlers (`browserAction`, credential fill resolution, navigation/click/fill/screenshot/scroll/tabs/wait/keyboard/back).
   - Keep `createBrowserAgentTools`, `supportsBrowserTools`, `BrowserToolName`, and all tool names/behavior identical.
4. **Close v6 Retro Orchestration Smells**
   - In `packages/control-plane/src/chat/orchestrator.ts`: delegate pending approval cancellation inside `stopRun()` to `this.approvalCoordinator.cancelPendingForRun(...)` instead of duplicating broadcast/resolve logic.
   - Extract `buildAssistantStatus` into a shared helper (e.g. `packages/control-plane/src/http/assistant-status.ts`) imported by both `system-routes.ts` and `assistant-settings-routes.ts`.
5. **Tighten `scripts/loop/ratchet-limits.json`**
   - Tighten `maxLines` in `scripts/loop/ratchet-limits.json` for `sentinel/proxy.ts`, `notifications/service.ts`, `sandbox/browser-tools.ts`, and `chat/orchestrator.ts` to match their new smaller sizes (never exceed previous caps).

## Acceptance Criteria

- [x] `packages/control-plane/src/sentinel/proxy.ts` is `<= 750` lines with `proxy-headers.ts`, `proxy-standin.ts`, and `proxy-forwarder.ts` cleanly extracted and all existing proxy + Ticket #01 tests passing without modification to public contracts.
- [x] `packages/control-plane/src/notifications/service.ts` is `<= 650` lines with `anti-noise.ts`, `payload-builder.ts`, and `delivery.ts` cleanly extracted.
- [x] `packages/control-plane/src/sandbox/browser-tools.ts` is `<= 450` lines with `browser-tool-schemas.ts`, `browser-snapshot-format.ts`, and `browser-tool-handlers.ts` cleanly extracted.
- [x] `orchestrator.ts` `stopRun()` delegates pending approval cancellation to `ApprovalCoordinator.cancelPendingForRun`, and `system-routes.ts` no longer imports from `assistant-settings-routes.ts`.
- [x] `scripts/loop/ratchet-limits.json` is tightened for all modified ratcheted files.
- [x] New focused behavior tests (`packages/control-plane/test/ticket03-v7-core-engines.test.ts`) directly verify `AntiNoiseGate` (quiet hours wrapping midnight across timezones, `[NO_ACTION]` suppression, cooldown dedup), `proxy-headers`/`proxy-standin` edge cases, and `browser-snapshot-format` + `orchestrator.stopRun` approval cancellation.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `pnpm run check:guardrails`, and `pnpm run check:traceability` pass cleanly.

## Resolution
- [2026-12-27T06:20:33.435Z] Integrated at 8e2fc36 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
