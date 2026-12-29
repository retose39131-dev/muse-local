# Ticket #03: Shared & Control Plane Five-Module Deep Decomposition (v20 Targets)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v20/spec.md`
**Skills:** .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

Deeply decompose all 5 Shared and Control Plane modules onboarded as v20 ratchet targets to `<= 260` lines each with zero breaking export removals, zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and genuinely cohesive deep modules (no 1-line pass-through wrappers):

1. **`packages/control-plane/src/notifications/payload-builder.ts` (`345 -> <= 260` lines)**:
   - Extract DB-row-to-DTO mappers and enum/header metadata helpers (`isNotificationEvent`, `isChannel`, `isDeliveryStatus`, `parseHeaderNames`, `toSettingsDto`, `toSubscriptionDto`, `toWebhookDto`, `toLogDto`, and row type aliases) into a cohesive sibling module (e.g. `packages/control-plane/src/notifications/notification-mappers.ts`).
   - Keep `payload-builder.ts` focused on deep-link formatting, template interpolation, webhook payload shaping, and event dispatch builders, re-exporting all previously exported symbols so callers see zero breaking changes.
2. **`packages/control-plane/src/system-files/service.ts` (`345 -> <= 260` lines)**:
   - Extract Sandbox workspace file listing/reading and response projection helpers (e.g. `packages/control-plane/src/system-files/system-files-workspace.ts`) so `SystemFilesService` focuses cleanly on core SQLite/Assistant/Memory synchronization and save orchestration.
   - Preserve all public exports, realtime broadcast payloads, and error codes (`VALIDATION_ERROR`, `SYSTEM_FILE_NOT_FOUND`, `SANDBOX_NOT_CONFIGURED`).
3. **`packages/control-plane/src/heartbeat/service.ts` (`342 -> <= 260` lines)**:
   - Extract checklist parsing, interval clamping, and settings/schedule state transition helpers (e.g. `packages/control-plane/src/heartbeat/heartbeat-schedule.ts`) while keeping `HeartbeatService` focused on timer lifecycle, DB persistence, and `tick()` execution.
   - Re-export `extractHeartbeatChecklistItems`, `DEFAULT_HEARTBEAT_INTERVAL_MS`, `DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS`, `HeartbeatSettingsRow`, `HeartbeatTickResult`, and `HeartbeatServiceOptions` cleanly.
4. **`packages/shared/src/chat.ts` (`342 -> <= 260` lines)**:
   - Extract Chat/Thread/Attachment/Run/Message DTO interfaces into a cohesive sibling module (e.g. `packages/shared/src/chat-dto.ts`) and re-export them from `packages/shared/src/chat.ts` (and ensure `packages/shared/src/index.ts` remains 100% compatible).
   - Fix the duplicate `"waiting_takeover"` bug inside `RUN_STATUSES` so every status appears exactly once, and add a unit test asserting `new Set(RUN_STATUSES).size === RUN_STATUSES.length`.
5. **`packages/control-plane/src/chat/tool-call-resolution.ts` (`341 -> <= 260` lines)**:
   - Extract approval-wait and step-transition operations (`beginApprovalWait`, `resumeRunAfterApproval`, `updateToolStep`, `reopenToolStep`, `ownerDeniedFailure`) into a cohesive sibling module (e.g. `packages/control-plane/src/chat/tool-call-approval-ops.ts`), keeping `tool-call-resolution.ts` focused on `resolveToolCall`, `recordToolFailure`, and `executeToolCall` while re-exporting all previously exported symbols.
6. **Ratchet Tightening & Public-Seam Behavior Tests**:
   - Tighten `scripts/loop/ratchet-limits.json` for all 5 targets to their exact new `countLines()` values (`<= 260`, setting `targetLines` equal to `maxLines`).
   - Add public-seam TDD unit tests (strictly importing `@muse/shared` rather than cross-package relative paths per `[workspace-package-boundary]`) covering all 5 decomposed domains including `RUN_STATUSES` uniqueness, Heartbeat checklist/schedule transitions, Notification DTO mapping + template interpolation, System Files core/workspace projection, and Tool Call approval-wait/denial/resolution flows.

## Acceptance Criteria

- [x] All 5 targets are `<= 260` lines with zero breaking export removals, zero circular ESM imports, and zero cross-package relative imports.
- [x] `RUN_STATUSES` in `@muse/shared` contains no duplicate entries (locked by unit test).
- [x] `scripts/loop/ratchet-limits.json` matches exact `countLines()` values for all 5 targets (`<= 260`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T12:36:31.552Z] Integrated at b9771c1 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
