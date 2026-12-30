# Ticket #04: Web Four-Module Deep Decomposition & `shadcn/ui` Alignment (v25 Targets)

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v25/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Deeply decompose all **4 Web onboarded v25 ratchet targets** to `<= 260` lines each with strict UI/business-logic isolation (`[isolation]`), zero breaking export removals, zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and full `shadcn/ui` + A11y + guardrail compliance (`[mcp-secret-preservation]`, `[workspace-hooks-and-confirm-bar]`, `[usage-hook-and-budget-card-hygiene]`, `[shadcn-button-icon]`, `[no-double-translated-notice]`, `[no-raw-hook-notice-error]`):

1. **`packages/web/src/components/common/email-inbox-panel.tsx` (`302 → <= 260` lines)**:
   - Extract pure presentational subcomponent `packages/web/src/components/common/email-inbox-detail.tsx` (rendering the email detail view with back button, sender/time/subject/recipients, `email-detail-redacted-notice`, `email-detail-error`, `email-detail-loading` with `role="status" aria-busy="true"`, `email-detail-body`, and Discuss / Draft Reply actions).
   - In `email-inbox-panel.tsx`, add `role="status" aria-busy="true" data-testid="email-inbox-loading"` to the loading `<Skeleton />` wrapper, add keyboard `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--accent)_55%,transparent)]` styling to `email-inbox-item` buttons, and pass `aria-busy={refreshing}` on `drawer-email-refresh` (or preserve `IconButton` busy semantics cleanly).
2. **`packages/web/src/components/connectors/mcp-server-form.tsx` (`300 → <= 260` lines)**:
   - Extract pure presentational subcomponent `packages/web/src/components/connectors/mcp-transport-fields.tsx` (the `stdio` vs `http`/`sse` `<FieldGroup>` transport inputs and the saved-Vault secret notice + clear `<Checkbox>` controls), while keeping `mcp-server-form.tsx` composing `<Card asChild variant="glass">`, `<form>`, submit/cancel actions, and full `[mcp-secret-preservation]` compliance (if any checked element moves to `mcp-transport-fields.tsx`, update `[mcp-secret-preservation]` in `check-guardrails.mjs` to verify both files without weakening any requirement).
   - Add `aria-hidden="true"` to the decorative `<Plus>` icon, add `aria-busy={submitting}` to `mcp-submit`, and remove redundant `h-8 rounded-lg` height overrides on `size="sm"` `<Button>` controls.
3. **`packages/web/src/components/settings/usage-budget-card.tsx` (`295 → <= 260` lines)**:
   - Extract pure presentational subcomponents `packages/web/src/components/settings/usage-breakdown-list.tsx` (by-day, by-model, by-thread summary rows + empty copy) and/or `packages/web/src/components/settings/usage-budget-form.tsx` (`BUDGET_FIELDS` form with `<FieldGroup>`, `<FormField>`, `<Input>`, and `budget-save` `<Button>` with `aria-busy={saving}` & `<Spinner data-icon="inline-start" />`).
   - Preserve every `data-testid`, `<Skeleton />` loading (`usage-budget-loading`), `<EmptyState testId="usage-budget-unavailable">`, and standalone visible `usage-notice` `<AlertBanner>`.
4. **`packages/web/src/hooks/use-goals.ts` (`292 → <= 260` lines)**:
   - Extract `packages/web/src/lib/goal-form-utils.ts` (`GoalFormState`, `emptyGoalForm`, `buildGoalMutationBody`, `partitionActiveGoals`), re-exporting `GoalFormState` and `emptyGoalForm` identically from `use-goals.ts` so every caller remains 100% compatible.
   - Preserve all 7 Goal categories (`TODO.md` F4), StrictMode-safe `mountedRef`, `loadSeqRef`, synchronous `busyRef` across all mutations, `[workspace-hooks-and-confirm-bar]`, and `[no-raw-hook-notice-error]` compliance.
5. **Ratchet Tightening & Public-Seam Unit + Browser Tests**:
   - Tighten `maxLines` and `targetLines` for all 4 Web files in `scripts/loop/ratchet-limits.json` to exact post-decomposition `countLines()` values (`<= 260`).
   - Write zero-`as` TDD tests clean under `[web-test-typecheck]`:
     - `packages/web/test/ticket04-v25-web-modules.test.tsx`: public-seam unit tests for `EmailInboxPanel`/`EmailInboxDetail`, `McpServerForm`/`McpTransportFields`, `UsageBudgetCard`/`UsageBreakdownList`/`UsageBudgetForm`, and `useGoals`/`goal-form-utils`;
     - `packages/web/test/ticket04-v25-web-modules.browser.test.tsx`: real Chromium `@vitest/browser-playwright` interaction tests covering inbox loading/detail navigation, MCP stdio vs HTTP form & Vault clear checkboxes, `UsageBudgetCard` breakdown + budget submit, and `useGoals` create/toggle/linkRoutine/delete flows.

## Acceptance Criteria

- [x] All 4 Web v25 targets are `<= 260` lines with zero breaking export removals, strict `[isolation]`, zero ESM cycles, and full `shadcn/ui` & guardrail compliance.
- [x] `scripts/loop/ratchet-limits.json` locks exact `maxLines` & `targetLines` for all 4 targets (`<= 260`).
- [x] Unit + `@vitest/browser-playwright` tests pass cleanly under `[web-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T07:34:18.622Z] Integrated at 3f307cb via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
