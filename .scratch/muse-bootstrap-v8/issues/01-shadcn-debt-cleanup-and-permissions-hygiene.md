# Ticket #01: Connectors, Sentinel & Permissions shadcn/ui Compliance Cleanup & Guardrails

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

The v7 independent Standards audit verified zero security, isolation, spinner, or backdrop blockers, while cataloguing specific carried-over `shadcn/ui` violations inside newly extracted Web files (`connectors/*`, `sentinel/*`, `settings/permissions/*`, `common/document-editor.tsx`, `common/email-inbox-panel.tsx`):
- Raw `<div className="grid gap-3 ...">` + raw `<label>` form blocks in `google-oauth-card.tsx`, `google-permissions-card.tsx`, and `mcp-connector-panel.tsx` instead of `FieldGroup` + `FormField`.
- Raw `<input type="checkbox">` in `sentinel-policies-panel.tsx:180` instead of `<Checkbox>`.
- Hand-rolled `<span>` badges (`effectBadge`), dashed empty-state `<p>`/`<div>` blocks, and raw `<button>` status pill in `sentinel-policies-panel.tsx`, `sentinel-audit-panel.tsx`, and `sentinel-approvals-panel.tsx` instead of `<Badge>`, `<EmptyState>`, and `<Button>`.
- Explicit icon sizing classes inside `<Button size="icon">` / `<Badge>` (`sentinel-policies-panel.tsx`, `connector-directory.tsx`) and `data-icon="inline-start"` on an icon-only button (`permissions-detail-pages.tsx:455`).
- Naming & cleanup debt: `PermissionsPolicyEditorModal` renders inline via `PermissionDetailPage` (rename to `PermissionsPolicyEditorPage`), unused `onSelect` prop on `EmailInboxPanel`, duplicate `escapeHtml` and conflicting `flex ... sm:grid` class in `document-editor.tsx`.

## Implementation Scope

1. **Shared `FieldGroup` primitive (`packages/web/src/components/ui/form-field.tsx`, `ui/index.ts`)**
   - Export a clean, reusable `FieldGroup` container (supporting `columns?: 1 | 2` or responsive className) alongside `FormField` so multi-column forms stop using ad-hoc raw `<div className="grid gap-3 ...">` + raw `<label>` markup.
2. **Converge Connectors & MCP Form Panels**
   - Update `packages/web/src/components/connectors/google-oauth-card.tsx`, `google-permissions-card.tsx`, `mcp-connector-panel.tsx`, and `connector-directory.tsx`:
     - Replace raw grid/label form wrappers with `FieldGroup` + `FormField`.
     - Remove redundant explicit icon sizing (`className="size-3"`) on `<Check />` inside `<Badge>` in `connector-directory.tsx`.
     - Preserve all existing `data-testid` attributes and form behaviors.
3. **Converge Sentinel Extracted Panels**
   - Update `packages/web/src/components/sentinel/sentinel-view-model.ts`, `sentinel-policies-panel.tsx`, `sentinel-audit-panel.tsx`, and `sentinel-approvals-panel.tsx`:
     - Replace `effectBadge(effect)` raw Tailwind class strings with semantic `BadgeTone` mapping (`effectBadgeTone`) and render `<Badge>` in both `sentinel-audit-panel.tsx` and `sentinel-policies-panel.tsx`.
     - Replace raw `<input type="checkbox">` in `sentinel-policies-panel.tsx` with `<Checkbox>` (preserving `id`, `checked`, `onCheckedChange`, and test IDs/accessibility).
     - Replace dashed `<div>` / `<p>` empty states with `<EmptyState>`.
     - Replace raw `<button data-testid="policy-toggle-enabled">` pill with `<Button>` (or `<Badge>` inside `<Button>`), and remove explicit `className="size-3.5"` on icons inside `<Button size="icon">`.
4. **Permissions Naming & Common Component Hygiene**
   - Rename `packages/web/src/components/settings/permissions/permissions-policy-editor-modal.tsx` (`PermissionsPolicyEditorModal`) to `permissions-policy-editor-page.tsx` (`PermissionsPolicyEditorPage`), updating `permissions-settings-panel.tsx`, tests, and the `[shadcn-dialog]` guardrail check in `scripts/loop/check-guardrails.mjs` to guard the renamed file!
   - Remove `data-icon="inline-start"` from the icon-only `<Button size="icon-sm">` in `packages/web/src/components/settings/permissions/permissions-detail-pages.tsx`.
   - Export `escapeHtml` from `packages/web/src/lib/markdown-editor.ts` (or reuse it) and remove the duplicate local `escapeHtml` and redundant `sm:grid sm:grid-cols-1` class in `packages/web/src/components/common/document-editor.tsx`.
   - Remove unused `onSelect` prop from `packages/web/src/components/common/email-inbox-panel.tsx` (after verifying no callers/tests rely on it; if a unit test uses it, update the test to use `onDiscuss` / inline detail selection cleanly).
5. **Encode Structural Guardrail (`scripts/loop/check-guardrails.mjs`)**
   - Add `[shadcn-checkbox]`: fail if any component file under `packages/web/src/components/` outside `packages/web/src/components/ui/` renders a raw `type="checkbox"` input instead of `<Checkbox>` / `<Switch>`.
   - Respect all existing `scripts/loop/ratchet-limits.json` limits (never exceed any file's `maxLines`).

## Acceptance Criteria

- [x] `FieldGroup` is exported from `packages/web/src/components/ui/form-field.tsx` (and `ui/index.ts`) and used by `google-oauth-card.tsx`, `google-permissions-card.tsx`, and `mcp-connector-panel.tsx`.
- [x] `sentinel-policies-panel.tsx`, `sentinel-audit-panel.tsx`, and `sentinel-approvals-panel.tsx` use `<Checkbox>`, `<Badge>`, `<EmptyState>`, and `<Button>` with zero raw `type="checkbox"`, zero hand-rolled `effectBadge` spans, and zero explicit icon sizing classes on icon buttons.
- [x] `PermissionsPolicyEditorPage` replaces `PermissionsPolicyEditorModal`, `scripts/loop/check-guardrails.mjs` `[shadcn-dialog]` verifies the renamed file remains inline (no `ModalDialog`), and `permissions-detail-pages.tsx` removes `data-icon="inline-start"` from icon-only buttons.
- [x] `document-editor.tsx` reuses shared `escapeHtml` and removes conflicting `sm:grid sm:grid-cols-1`; `email-inbox-panel.tsx` has zero unused props.
- [x] `scripts/loop/check-guardrails.mjs` enforces `[shadcn-checkbox]` and passes alongside `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, and `pnpm run check:traceability`.
- [x] New browser tests (`packages/web/test/ticket01-v8-shadcn-cleanup.browser.test.tsx`) verify `<Checkbox>` toggling in `SentinelPoliciesPanel`, `<Badge>` / `<EmptyState>` rendering in Sentinel panels, and `FieldGroup` form controls in Google OAuth / permissions cards in Playwright Chromium.

## Resolution
- [2026-12-27T08:48:28.178Z] Integrated at 81110de via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
