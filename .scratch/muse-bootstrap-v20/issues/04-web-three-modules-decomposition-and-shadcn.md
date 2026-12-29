# Ticket #04: Web Three-Module Deep Decomposition (v20 Targets)

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v20/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

Deeply decompose the remaining 3 Web modules onboarded as v20 ratchet targets to `<= 260` lines each while strictly preserving UI/business-logic isolation (`[isolation]`), `shadcn/ui` conventions (`[shadcn-button-icon]`, `[shadcn-field-group]`), zero circular ESM imports (`[esm-no-cycles]`), and all existing `data-testid` and exported symbol contracts:

1. **`packages/web/src/hooks/use-feed.ts` (`352 -> <= 260` lines)**:
   - Extract cohesive child hook(s) (for example `packages/web/src/hooks/use-feed-provenance.ts` encapsulating `why` state, `whySeqRef`, `whyPostIdRef`, `openWhy`, `closeWhy`, and deletion invalidation, and/or `packages/web/src/hooks/use-feed-guidance.ts` encapsulating `prompt`, `promptDraft`, `editingPrompt`, `savingPrompt`, `promptSeqRef`, `savingPromptRef`, `savePrompt`, and `cancelPromptEdit`).
   - Keep `useFeed()`'s exact public return contract and all concurrency guarantees (`mountedRef`, `loadSeqRef`, `whySeqRef`, `savingPromptRef`, `mutatingPostsRef`).
   - Update `[workspace-hooks-and-confirm-bar]` in `scripts/loop/check-guardrails.mjs` (and `.agents/skills/muse-bootstrap-loop/SKILL.md` if file paths change) cleanly so every moved invariant is still statically enforced across `use-feed.ts` and its extracted child hook(s) without keeping dead code.
2. **`packages/web/src/components/connectors/google-oauth-card.tsx` (`342 -> <= 260` lines)**:
   - Extract `GoogleOAuthGuide` (or setup steps + Vault credential form) into a pure presentational sibling component (e.g. `packages/web/src/components/connectors/google-oauth-guide.tsx`) and re-export both `GoogleConnectorCard` and `GoogleOAuthGuide` from `google-oauth-card.tsx`.
   - Preserve all `data-testid` attributes (`google-connector-card`, `google-connector-status`, `google-connect`, `google-disconnect`, `google-needs-reauth`, `google-account-email`, `google-oauth-guide`, `google-redirect-uri-display`, `google-testing-mode-warning`, `google-client-id-input`, `google-client-secret-input`, `google-redirect-uri-input`, `google-save-credentials`), `aria-busy={busy === "credentials"}`, `<Spinner data-icon="inline-start" />`, and `data-icon="inline-start"` action icons.
   - Update `[settings-hooks-lifecycle]` in `scripts/loop/check-guardrails.mjs` if `GoogleOAuthGuide` moves to a sibling file so `aria-busy` and `<Spinner data-icon="inline-start" />` continue to be enforced on the actual component file.
3. **`packages/web/src/components/settings/data-controls-panel.tsx` (`339 -> <= 260` lines)**:
   - Extract pure presentational card subcomponents (e.g. `packages/web/src/components/settings/data-memory-card.tsx` for Memory export/import card and `packages/web/src/components/settings/data-reset-card.tsx` for Reset Muse danger-zone card) receiving all state and callbacks via props (zero `api.*` imports inside presentational subcomponents per `[isolation]`).
   - Keep `DataControlsPanel` focused on coordinating `useDataControls()` + modal state and composing `<SectionCard>` cards with zero breaking changes to props or `data-testid` hooks (`settings-data-panel`, `data-controls-notice`, `data-privacy-card`, `data-memory-card`, `memory-manage-open`, `data-memory-export`, `data-memory-import-open`, `data-memory-import-form`, `data-memory-import-text`, `data-memory-import-submit`, `data-memory-import-file`, `data-export-card`, `data-export-all`, `data-reset-card`, `data-reset-confirmation`, `data-reset-submit`, `sandbox-reset-toggle`, `memory-manager-dialog`, `memory-manager-close`).
   - Update `[data-export-security]` in `scripts/loop/check-guardrails.mjs` cleanly so busy/Field layout checks inspect the extracted cards as well as `data-controls-panel.tsx`.
4. **Ratchet Tightening & TDD Unit + Browser Tests**:
   - Tighten `scripts/loop/ratchet-limits.json` for all 3 Web targets to their exact new `countLines()` values (`<= 260`, setting `targetLines` equal to `maxLines`).
   - Add unit tests for `useFeed()` / extracted child hook concurrency (stale provenance discard, prompt save vs slow initial load, delete post invalidates open provenance dialog) and `@vitest/browser-playwright` tests verifying `GoogleConnectorCard`, `GoogleOAuthGuide`, and `DataControlsPanel` interactive behaviors, busy spinners, and confirmation gating.

## Acceptance Criteria

- [x] `use-feed.ts`, `google-oauth-card.tsx`, and `data-controls-panel.tsx` are all `<= 260` lines with zero breaking export removals and zero circular ESM imports.
- [x] All extracted presentational components strictly obey `[isolation]`, `[shadcn-button-icon]`, `[shadcn-field-group]`, and preserve every existing `data-testid`.
- [x] `scripts/loop/ratchet-limits.json` matches exact `countLines()` values for all 3 Web targets (`<= 260`), and updated guardrails remain strict across extracted files.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T13:15:05.584Z] Integrated at b51c199 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
