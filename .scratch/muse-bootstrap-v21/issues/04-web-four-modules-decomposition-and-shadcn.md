# Ticket #04: Web Four-Module Deep Decomposition (v21 Targets)

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v21/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

Deeply decompose all 4 Web modules onboarded as v21 ratchet targets to `<= 260` lines each while strictly preserving UI/business-logic isolation (`[isolation]`), `shadcn/ui` conventions (`[shadcn-button-icon]`, `[shadcn-field-group]`, `[no-double-translated-notice]`), zero circular ESM imports (`[esm-no-cycles]`), and all existing `data-testid` and exported symbol contracts:

1. **`packages/web/src/components/common/calendar-agenda-panel.tsx` (`333 -> <= 260` lines)**:
   - Extract the event detail view into a pure presentational sibling component (e.g. `packages/web/src/components/common/calendar-event-detail.tsx`) receiving event data, labels, and `onBack`/`onDiscuss`/`onPrepareAgenda` via props.
   - Preserve every `data-testid` (`calendar-agenda-panel`, `calendar-agenda-refresh`, event items, detail view, redacted notice, Discuss/Prepare actions), `aria-busy`, `<Spinner data-icon="inline-start" />`, and `CalendarAgendaPanelProps` export.
2. **`packages/web/src/hooks/use-shell-navigation.ts` (`326 -> <= 260` lines)**:
   - Extract pure route/path parsing, URL synchronization, and shell destination helpers into a cohesive pure module (e.g. `packages/web/src/lib/shell-routes.ts`) so `useShellNavigation` focuses cleanly on React navigation state, history listeners, and view transitions with zero breaking return-shape changes.
3. **`packages/web/src/components/notifications/webhook-section-card.tsx` (`325 -> <= 260` lines)**:
   - Extract pure presentational sibling subcomponent(s) (e.g. `packages/web/src/components/notifications/webhook-form.tsx` and/or `webhook-list-item.tsx`) receiving state and callbacks via props, keeping `WebhookSectionCard` as the cohesive `<Card variant="glass">` container while preserving `WebhookFormModel`, `WebhookActionsModel`, `WebhookSectionCardProps`, every `data-testid`, and `[webhook-header-preservation]` (updating `scripts/loop/check-guardrails.mjs` and `.agents/skills/muse-bootstrap-loop/SKILL.md` cleanly to inspect extracted subcomponents if form JSX moves).
4. **`packages/web/src/hooks/use-system-file-mutations.ts` (`325 -> <= 260` lines)**:
   - Extract pure System File sorting, Sandbox entry mapping, and filename validation helpers (`sortEntries`, `mapSandboxEntriesToSystemFiles`, `validateNewSystemFileName`, `DeleteSystemFileTarget`) into a cohesive pure module (e.g. `packages/web/src/lib/system-file-helpers.ts`) and re-export them from `use-system-file-mutations.ts` so `useSystemFileMutations` focuses cleanly on editor draft state, concurrency refs (`savingRef`, `mutatingRef`), and save/create/delete actions.
5. **Ratchet Tightening & TDD Unit + Browser Tests**:
   - Tighten `scripts/loop/ratchet-limits.json` for all 4 Web targets to their exact new `countLines()` values (`<= 260`, setting `targetLines` equal to `maxLines`).
   - Add unit tests for `shell-routes.ts`, `useShellNavigation`, and `system-file-helpers.ts` / `useSystemFileMutations`, plus `@vitest/browser-playwright` tests verifying `CalendarAgendaPanel` (list -> detail -> Discuss/Prepare/Back + redacted notice) and `WebhookSectionCard` (create/edit/clear-headers checkbox/toggle/test/delete with accurate `@muse/shared` DTOs — zero Mock Drift).

## Acceptance Criteria

- [x] All 4 Web targets (`calendar-agenda-panel.tsx`, `use-shell-navigation.ts`, `webhook-section-card.tsx`, `use-system-file-mutations.ts`) are `<= 260` lines with zero breaking export removals and zero circular ESM imports.
- [x] All extracted presentational components strictly obey `[isolation]`, `[shadcn-button-icon]`, `[shadcn-field-group]`, `[no-double-translated-notice]`, and preserve every existing `data-testid`.
- [x] `scripts/loop/ratchet-limits.json` matches exact `countLines()` values for all 4 Web targets (`<= 260`), and updated guardrails remain strict across extracted files.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T17:19:11.583Z] Integrated at 2c567ec via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
