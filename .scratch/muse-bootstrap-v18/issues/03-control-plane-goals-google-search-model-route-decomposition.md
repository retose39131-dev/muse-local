# Ticket #03: Control Plane Goals, Google Connector Routes, Web Search & Model Route Store Four-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

Four onboarded v18 Control Plane ratchet targets (`ownerTicket: "18"`, `371–383` lines) mix distinct responsibilities inside single modules:
1. `packages/control-plane/src/goals/service.ts` (`383` lines): Goal CRUD/validation/DTO mapping and linked Routine synchronization.
2. `packages/control-plane/src/http/routes/google-connector-routes.ts` (`382` lines): Query validation, Gmail/Calendar response formatting, and OAuth/permissions HTTP routes.
3. `packages/control-plane/src/web/search-settings.ts` (`375` lines): Vault-backed settings storage/transaction lifecycle vs. outbound search provider HTTP execution & test probing.
4. `packages/control-plane/src/llm/model-route-store.ts` (`371` lines): SQLite/Vault route & key persistence vs. provider endpoint resolution, live model listing, and connection testing.

## Scope & Implementation Plan

Decompose all 4 targets into cohesive, acyclic deep leaf modules with zero breaking export removals and strict guardrail preservation:

1. **`packages/control-plane/src/goals/service.ts` (`<= 260` lines)**:
   - Extract goal validation, check-in instruction formatting, DTO serialization, and linked-Routine sync helpers into a cohesive leaf module (e.g. `packages/control-plane/src/goals/goal-routine-sync.ts`). Preserve `GoalService`, `GoalServiceOptions`, `GoalRoutineSync`, and all existing behavior.
2. **`packages/control-plane/src/http/routes/google-connector-routes.ts` (`<= 260` lines)**:
   - Extract Gmail/Calendar query validation, attendee/time parsing, and response mappers (e.g. `packages/control-plane/src/http/routes/google-connector-helpers.ts`) while keeping `registerGoogleConnectorRoutes` and `GoogleConnectorRouteDeps` intact and strictly preserving `[gmail-sanitize]` (`sanitizeGmailSummary`, `sanitizeGmailDetail`, `redacted`, `redactionNotice`) and `[calendar-agenda]` (`GET /api/connectors/calendar/events`, `sanitizeCalendarEvent`) in `google-connector-routes.ts`.
3. **`packages/control-plane/src/web/search-settings.ts` (`<= 260` lines)**:
   - Extract provider URL/secret formatting, outbound provider search execution, and test-probe helpers into a leaf module (e.g. `packages/control-plane/src/web/search-provider-client.ts`) while keeping `SearchSettingsService.update()` with `this.db.transaction(`, `this.vault.deleteSecret(`, and `=== null` directly inside `search-settings.ts` so `[search-key-preservation]` stays strictly satisfied.
4. **`packages/control-plane/src/llm/model-route-store.ts` (`<= 260` lines)**:
   - Extract provider endpoint resolution, model discovery, and provider connection testing helpers into a leaf module (e.g. `packages/control-plane/src/llm/provider-runtime.ts`) while preserving `ModelRouteStore`, `ResolvedModelRoute`, `ProviderRuntimeConfig`, and `ModelRouteStoreOptions`.
5. **Ratchets & Behavior Tests**:
   - Tighten `maxLines` and `targetLines` for all 4 decomposed files in `scripts/loop/ratchet-limits.json` to their exact new `countLines()` values (`<= 260`).
   - Add public behavior tests (`packages/control-plane/test/ticket03-v18-control-plane-modules.test.ts`) verifying Goal-Routine sync, Gmail/Calendar route sanitization & query bounds, Search provider execution/error handling & Vault key preservation, and ModelRouteStore runtime resolution/model fetching. Do NOT duplicate ad-hoc filesystem cycle checkers (`[esm-no-cycles]` enforces acyclic ESM repo-wide).

## Acceptance Criteria

- [x] All 4 Control Plane targets (`goals/service.ts`, `google-connector-routes.ts`, `web/search-settings.ts`, `llm/model-route-store.ts`) are `<= 260` lines with zero breaking export removals and exact tightened ceilings in `scripts/loop/ratchet-limits.json`.
- [x] All existing guardrails (`[gmail-sanitize]`, `[calendar-agenda]`, `[search-key-preservation]`, `[esm-no-cycles]`) pass cleanly with zero circular ESM imports.
- [x] New behavior tests in `packages/control-plane/test/ticket03-v18-control-plane-modules.test.ts` verify public interfaces of all 4 decomposed module families without implementation-coupled file scanners.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T05:47:56.045Z] Integrated at 9c579c2 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
