# Ticket #02: Global shadcn/ui Debt Closure & Structural Guards

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

The v6 cross-model dual-axis review and codebase scan identified remaining legacy UI standard violations across `packages/web/src/components/`:
- 16 component files still render hand-rolled `animate-spin` spans or raw `<Loader2 className="... animate-spin" />` instead of the shared `<Spinner />` primitive in `packages/web/src/components/ui/spinner.tsx`.
- `shell.tsx` and `sidebar.tsx` still use hardcoded `bg-black/20` and `bg-black/15` mobile scrims instead of semantic tokens.
- Legacy panels extracted during v6 (`settings-view.tsx`, `builtin-provider-keys-panel.tsx`, `custom-providers-panel.tsx`, `model-routes-panel.tsx`, `model-settings-appearance-panel.tsx`, `approval-edit-panel.tsx`, `drawer-sentinel-tab.tsx`, `document-editor.tsx`, `task-detail-timeline.tsx`) still contain raw `<input>` elements, hand-styled `role="alert"` blocks, hand-built two-way toggle buttons, raw pill badges/buttons, repeated header `<button>` wrappers instead of `<IconButton>`, or duplicate lucide imports.

## Architecture & Implementation Scope

1. **Converge All Spinners onto `<Spinner />`**
   - Inspect `packages/web/src/components/ui/spinner.tsx` (enhance size/className props if needed while keeping it pure and lightweight).
   - Replace every hand-rolled `animate-spin` element across all 15 non-`spinner.tsx` files under `packages/web/src/components/` (`artifact-preview.tsx`, `assistant/assistant-profile-header.tsx`, `assistant/drawer-activity-tab.tsx`, `settings/builtin-provider-keys-panel.tsx`, `settings/custom-providers-panel.tsx`, `settings/model-routes-panel.tsx`, `task-detail-modal.tsx`, `views/connectors-view.tsx`, `views/memory-settings-panel.tsx`, `views/notification-settings-panel.tsx`, `views/passkey-settings-panel.tsx`, `views/routines-view.tsx`, `views/sandbox-reset-panel.tsx`, `views/settings-view.tsx`, `views/usage-view.tsx`) with `<Spinner />`.
2. **Replace Raw Backdrop Colors with Semantic Scrim Tokens**
   - Define `--bg-scrim` (light & dark mode appropriate) in `packages/web/src/styles.css` (within `rawHexAllowlist` or using `rgba(...)`/`color-mix(...)` semantic tokens so raw hex count does NOT increase).
   - Replace `bg-black/20` in `packages/web/src/components/shell.tsx` and `bg-black/15` in `packages/web/src/components/sidebar.tsx` with the semantic scrim class.
3. **Standardize Remaining Extracted Panels onto `components/ui/` Primitives**
   - `settings-view.tsx`: replace raw `role="alert"` error div with `<AlertBanner tone="error">`, replace custom pill span with `<Badge>`, and use `<Spinner />`.
   - `approval-edit-panel.tsx`: replace raw `<input>` controls with `<Input>` / `<FormField>` preserving all existing `data-testid` attributes and labels.
   - `custom-providers-panel.tsx`: replace raw `<label>` + `<Select>`/`<Input>`/`<Textarea>` wrappers with consistent `<FormField>` and `<Button>` primitives preserving all `data-testid` attributes.
   - `model-settings-appearance-panel.tsx`: converge the light/dark and Chinese/English two-way button groups onto shared `<SegmentedControl>` or `<Button>` primitives while preserving `data-testid="settings-theme-light"`, `settings-theme-dark`, `settings-language-zh`, `settings-language-en`, and `aria-pressed` semantics.
   - `drawer-sentinel-tab.tsx`: converge pending count pill, approve/deny action buttons, and policy summary pills onto `<Badge>` and `<Button>` preserving `drawer-approval-deny`, `drawer-approval-approve`, and `drawer-open-sentinel`.
   - `document-editor.tsx`: replace repeated raw header `<button>` instances with `<IconButton>` (preserving every `data-testid`, `aria-label`, `aria-pressed`, and `moreButtonRef` anchoring) and clean up duplicate/redundant effect refs if present.
   - `task-detail-timeline.tsx`: clean up the duplicate `lucide-react` import noted in v6 Retro.
   - Respect all existing `ratchet-limits.json` line ceilings! (Do NOT grow any ratcheted file past its `maxLines`.)
4. **Encode Mechanical Guardrails (`scripts/loop/check-guardrails.mjs`)**
   - Add `[shadcn-spinner]`: fail if any file in `packages/web/src/components` other than `packages/web/src/components/ui/spinner.tsx` uses `animate-spin`.
   - Add `[shadcn-backdrop]`: fail if any file in `packages/web/src/components` uses raw `bg-black/` or `bg-white/` backdrop utility classes instead of semantic tokens.

## Acceptance Criteria

- [x] Zero occurrences of `animate-spin` exist under `packages/web/src/components/` outside `packages/web/src/components/ui/spinner.tsx`.
- [x] Zero occurrences of `bg-black/` or `bg-white/` exist under `packages/web/src/components/`; mobile scrims in `shell.tsx` and `sidebar.tsx` use semantic CSS tokens.
- [x] `settings-view.tsx`, `builtin-provider-keys-panel.tsx`, `custom-providers-panel.tsx`, `model-routes-panel.tsx`, `model-settings-appearance-panel.tsx`, `approval-edit-panel.tsx`, `drawer-sentinel-tab.tsx`, `document-editor.tsx`, and `task-detail-timeline.tsx` use shared `components/ui/` primitives with all existing `data-testid` contracts and pure UI/business isolation intact.
- [x] `scripts/loop/check-guardrails.mjs` enforces `[shadcn-spinner]` and `[shadcn-backdrop]` and passes cleanly alongside `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, and `pnpm run check:traceability`.
- [x] Browser tests (`packages/web/test/ticket02-v7-shadcn-primitives.browser.test.tsx`) verify rendered `<Spinner />` loading states, semantic scrims, appearance/language toggles (`aria-pressed`), approval email/calendar `<Input>` editors, and drawer Sentinel actions in real Playwright Chromium.

## Resolution
- [2026-12-27T05:33:14.181Z] Integrated at bb94357 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
