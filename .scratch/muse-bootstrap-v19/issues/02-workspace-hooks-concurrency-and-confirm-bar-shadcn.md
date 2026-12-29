# Ticket #02: Workspace Hooks (`useFeed`, `useGoals`, `useIdeas`) Concurrency Hardening & `<ConfirmBar>` `shadcn/ui` Migration

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v19/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Harden `useFeed` (`packages/web/src/hooks/use-feed.ts`)**:
   - Add StrictMode-safe `mountedRef` (set `true` on effect mount, `false` on unmount), `loadSeqRef` (superseding out-of-order initial `load()` and realtime `loadPosts()` refreshes so slower responses never overwrite newer posts or mutations), `whySeqRef` (preventing an older `api.feedProvenance()` response from overwriting a newly opened post's `why` dialog or re-opening after `closeWhy()`), and synchronous `savingPromptRef` + per-post `mutatingPostsRef` guards to prevent duplicate same-tick prompt saves, likes, or deletes.
2. **Harden `useGoals` (`packages/web/src/hooks/use-goals.ts`)**:
   - Add StrictMode-safe `mountedRef`, `loadSeqRef` (preventing stale initial/realtime `Promise.all([api.goals(), api.routines()])` responses from clobbering newer updates), and synchronous `busyRef` locking across `submitGoal`, `toggleStatus`, `togglePause`, `handleDelete`, and `linkRoutine` so same-tick double clicks cannot send duplicate requests; suppress all post-unmount state updates.
3. **Harden `useIdeas` (`packages/web/src/hooks/use-ideas.ts`)**:
   - Add StrictMode-safe `mountedRef`, `loadSeqRef`, synchronous `busyRef` (guarding `startIdea` and `dismissIdea`), and synchronous `generatingRef` (guarding `generate`) so same-tick clicks cannot double-fire mutations or overwrite state after unmount.
4. **Migrate shared `<ConfirmBar>` (`packages/web/src/components/ui/confirm-bar.tsx`) to `shadcn/ui`**:
   - Replace raw `<button>` elements in `ConfirmBar` with repo `<Button>` primitives (`variant="ghost"` `size="sm"` for cancel, `variant={tone === "danger" ? "destructive" : "default"}` `size="sm"` for confirm, `className="rounded-full"`), adding `aria-busy={busy}` and `{busy ? <Spinner data-icon="inline-start" /> : null}` on the confirm button while preserving `role="alertdialog"`, `data-testid={testId}`, `confirmLabel`, `cancelLabel`, and `[shadcn-button-icon]` compliance.
   - Verify all callers (including `BrowserSettingsPanel` and existing browser tests) continue working seamlessly.
5. **Structural Guardrail (`[workspace-hooks-and-confirm-bar]`)**:
   - Encode `[workspace-hooks-and-confirm-bar]` in `scripts/loop/check-guardrails.mjs` verifying StrictMode-safe `mountedRef`, `loadSeqRef`, and synchronous ref locks across `use-feed.ts`, `use-goals.ts`, and `use-ideas.ts`, plus `<Button` / `<Spinner data-icon="inline-start"` / `aria-busy={busy}` and zero raw `<button` in `packages/web/src/components/ui/confirm-bar.tsx`.
   - Document `[workspace-hooks-and-confirm-bar]` under `## Hard Guards` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
6. **TDD Behavior Coverage**:
   - Web unit tests (`packages/web/test/ticket02-v19-workspace-hooks-and-confirm-bar.test.ts`): verify out-of-order `loadSeqRef`, `whySeqRef`, same-tick synchronous dedup, and StrictMode/unmount safety across `useFeed`, `useGoals`, and `useIdeas`.
   - Browser tests (`packages/web/test/ticket02-v19-workspace-hooks-and-confirm-bar.browser.test.tsx`): verify `<ConfirmBar>` renders `shadcn/ui` `<Button>` controls, `aria-busy` + `<Spinner />` while busy, cancel/confirm callbacks, and zero manual button-icon size overrides.

## Acceptance Criteria

- [x] `useFeed`, `useGoals`, and `useIdeas` enforce StrictMode-safe `mountedRef`, `loadSeqRef`, and synchronous concurrency/re-entrancy locks (`whySeqRef` + `savingPromptRef` in `useFeed`, `busyRef` in `useGoals`/`useIdeas`, `generatingRef` in `useIdeas`).
- [x] `packages/web/src/components/ui/confirm-bar.tsx` renders `<Button>` and `<Spinner data-icon="inline-start" />` with `aria-busy={busy}` and zero raw `<button>` tags.
- [x] `[workspace-hooks-and-confirm-bar]` is enforced in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v19 --base main` all pass.

## Resolution
- [2026-12-29T08:38:50.956Z] Integrated at e3b4a39 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
