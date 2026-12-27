# Ticket #04: Web Permissions, Thread Chat & Management Views Deep-Module Decomposition

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md

## Context

After v6 decomposed the first 6 large frontend files, the next four largest Web modules are:
1. `packages/web/src/components/settings/permissions-settings-panel.tsx` (`839` lines, ratcheted) — mixes preset cards, overview routing, 4 detail pages, policy modal editor, and Sentinel audit display.
2. `packages/web/src/hooks/use-thread-chat.ts` (`804` lines, ratcheted) — mixes pure message/run/step/approval state reconciliation with WebSocket lifecycle, optimistic sends, steering, and HTTP reconciliation.
3. `packages/web/src/components/views/connectors-view.tsx` (`771` lines) — mixes integration directory filtering, Google OAuth credential setup, per-service permissions, and MCP panel framing.
4. `packages/web/src/components/views/sentinel-view.tsx` (`758` lines) — mixes pending approvals, policy CRUD forms, Stand-in Tokens, and audit log filtering.

## Deep Module Decomposition Plan

1. **Decompose `packages/web/src/components/settings/permissions-settings-panel.tsx` (`<= 380` lines)**
   - Extract focused presentation & view-model modules under `packages/web/src/components/settings/permissions/`:
     - `permissions-view-model.ts` (pure mapping helpers: `overviewItemDetail`, `overviewEffectTone`, `effectLabel`, types).
     - `permissions-overview.tsx` (presets + domain overview cards).
     - `permissions-detail-page.tsx` (generic detail frame, sections, item rows).
     - `permissions-policy-editor-modal.tsx` (create/edit policy modal using `ModalDialog`, `FormField`, `Input`, `Select`, `Button`).
   - Keep `PermissionsSettingsPanel` public props, behavior, and all `data-testid` attributes identical.
2. **Decompose `packages/web/src/hooks/use-thread-chat.ts` (`<= 400` lines)**
   - Extract `packages/web/src/lib/thread-chat-reducer.ts`: pure, unit-testable state reconciliation module containing `isActiveStatus`, `isTerminalStatus`, `shouldAcceptHttpRunUpdate`, `findExistingRun`, `sortMessages`, `upsertMessage`, `upsertApproval`, `mergeStep`, `applyRun`, `applyStep`, and realtime event patch helpers.
   - Extract `packages/web/src/hooks/use-thread-realtime.ts`: focused WebSocket subscription, reconnection state, and snapshot/delta dispatching hook consumed by `useThreadChat`.
   - Keep `ThreadChatController` and `useThreadChat` public API 100% compatible.
3. **Decompose `packages/web/src/components/views/connectors-view.tsx` (`<= 420` lines) & `sentinel-view.tsx` (`<= 420` lines)**
   - Under `packages/web/src/components/connectors/`: extract pure presentational subcomponents (e.g., `connector-directory.tsx`, `google-oauth-card.tsx`, `google-permissions-card.tsx`) receiving data & callbacks via props (zero direct `api.*` / `fetch` / `WebSocket` inside presentational subcomponents).
   - Under `packages/web/src/components/sentinel/`: extract pure presentational subcomponents (e.g., `sentinel-policies-panel.tsx`, `sentinel-audit-panel.tsx`, `sentinel-standin-panel.tsx`) preserving every `data-testid` (`sentinel-pending-approvals`, `audit-entry`, `data-run-id`, `data-decision`, etc.).
   - Honor `[shadcn-spinner]`, `[shadcn-backdrop]`, `AGENTS.md` UI/business isolation, and zero raw hex regressions.
4. **Update `scripts/loop/ratchet-limits.json`**
   - Tighten `maxLines` for `permissions-settings-panel.tsx` and `use-thread-chat.ts` to match their new smaller sizes, and add exact ceilings for `connectors-view.tsx` and `sentinel-view.tsx`.

## Acceptance Criteria

- [x] `packages/web/src/components/settings/permissions-settings-panel.tsx` is `<= 380` lines.
- [x] `packages/web/src/hooks/use-thread-chat.ts` is `<= 400` lines with pure `packages/web/src/lib/thread-chat-reducer.ts` and `packages/web/src/hooks/use-thread-realtime.ts` cleanly extracted.
- [x] `packages/web/src/components/views/connectors-view.tsx` is `<= 420` lines and `packages/web/src/components/views/sentinel-view.tsx` is `<= 420` lines.
- [x] All extracted presentational components are pure (props + callbacks only, zero `api.*`/`fetch`/`WebSocket`) and preserve all existing `data-testid` contracts used by tests and `scripts/verify-muse.mjs`.
- [x] `scripts/loop/ratchet-limits.json` is updated with tightened ceilings for all 4 files.
- [x] New TDD tests verify: (a) `packages/web/test/ticket04-v7-thread-chat-reducer.test.ts` covering monotonic run status reconciliation, out-of-order step merges, approval upserts, and message sorting, and (b) `packages/web/test/ticket04-v7-views-modular.browser.test.tsx` verifying permissions overview/detail/policy editor, connectors directory filtering, and sentinel pending approvals/audit rendering in real Playwright Chromium.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `pnpm run check:guardrails`, and `pnpm run check:traceability` pass cleanly.

## Resolution
- [2026-12-27T06:53:17.487Z] Integrated at 1e7ab51 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
