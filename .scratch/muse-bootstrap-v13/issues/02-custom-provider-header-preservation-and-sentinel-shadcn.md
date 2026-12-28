# Ticket #02: Custom Provider Vault Header Preservation & Sentinel shadcn/ui Cleanup

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Two concrete quality and data-integrity gaps were surfaced by our v12 dual-axis review:
1. **Silent Vault Header Wiping on Custom Provider Edit**: `CustomProvidersPanel` never receives decrypted Vault header values (only `headerNames: string[]`), so `beginEditCustom()` initializes `customHeaders` to `""`. However, `buildCustomProviderUpdateRequest()` (`packages/web/src/lib/model-providers-draft.ts:163`) unconditionally sends `headers: validated.hasHeaders ? validated.headers : null`, silently wiping saved encrypted headers whenever the Owner renames a provider or updates its Base URL. Additionally, editing allows submitting an empty `baseUrl: ""`.
2. **Remaining Non-`shadcn/ui` Elements in Sentinel & Approvals**: `SentinelAuditPanel` still renders hand-rolled glass containers (`rounded-2xl border border-fill-divider bg-fill-primary ... backdrop-blur`) instead of `<Card variant="glass" asChild>`, and `ApprovalHistoryItem` renders raw `<button>` elements for `Hide approval details` and `approval-history-revoke` instead of `shadcn/ui` `<Button>`.

## Implementation Scope

1. **Preserve Vault Headers & Validate `baseUrl` on Custom Provider Edit (`packages/web/src/lib/model-providers-draft.ts`, `packages/web/src/hooks/use-custom-model-providers.ts`, `packages/web/src/components/settings/custom-providers-panel.tsx`, `packages/web/src/components/views/settings-view.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`)**
   - Update `validateCustomProviderDraft()` so editing a custom provider requires both `name` AND `baseUrl` to be non-empty (`"Name and Base URL are required."` when editing with missing fields).
   - Add `clearHeaders?: boolean` to `CustomProviderDraftInput` / `ValidatedCustomProviderDraft` (default `false`):
     - When `validated.hasHeaders` is `true`: include `headers: validated.headers` (replaces Vault headers).
     - When `validated.hasHeaders` is `false` and `validated.clearHeaders` is `true`: include `headers: null` (explicitly clears Vault headers).
     - When `validated.hasHeaders` is `false` and `validated.clearHeaders` is `false`: **omit `headers`** (`undefined`) from `CustomProviderUpdateRequest`, so the backend's `if (request.headers !== undefined)` preserves existing encrypted Vault headers untouched!
   - In `useCustomModelProviders()`:
     - Track `editingHeaderNames: string[]` (set from `provider.headerNames` in `beginEditCustom()`, cleared in `resetCustomForm()`) and `clearCustomHeaders: boolean` (`setClearCustomHeaders`; auto-resets to `false` if the user types into `customHeaders`).
   - In `CustomProvidersPanel` (`shadcn/ui` only, zero `api.*` calls):
     - When editing a provider with `editingHeaderNames.length > 0`, show a clear note listing saved header names (e.g. `Saved Vault headers: ... — leave blank to keep them.`) and render a `shadcn/ui` `<Checkbox>` (`id="custom-provider-clear-headers"`, `data-testid="custom-provider-clear-headers"`) paired with a clickable label `"Clear saved custom headers"` (disabled when `customHeaders.trim().length > 0` or `customBusy !== null`).
   - Keep **`packages/web/src/components/views/settings-view.tsx <= 203` lines** (strict ratchet ceiling! Pass grouped props or keep destructuring compact so `settings-view.tsx` stays `<= 203` lines).
   - Add Simplified Chinese translations for all new canonical English keys to `packages/web/src/lib/i18n-zh-extra.ts`.
2. **Migrate `SentinelAuditPanel` & `ApprovalHistoryItem` to `shadcn/ui` (`packages/web/src/components/sentinel/sentinel-audit-panel.tsx`, `packages/web/src/components/common/approval-history-item.tsx`)**
   - In `SentinelAuditPanel`, replace hand-rolled glass `rounded-2xl border border-fill-divider bg-fill-primary ... shadow-sm backdrop-blur` classes on the filter `<form>` and each `audit-entry` `<article>` with `<Card variant="glass" asChild>` (preserving every `data-testid`, `data-*` attribute, layout, and `aria-labelledby`).
   - In `ApprovalHistoryItem`, replace the two native `<button>` elements inside the expanded details panel (`Hide approval details` and `approval-history-revoke`) with `shadcn/ui` `<Button type="button" variant="link" size="sm">` and `<Button type="button" variant="secondary" size="sm">`, preserving `data-testid="approval-history-revoke"`, `aria-label`, `disabled`, and `event.stopPropagation()`.
3. **Tests (TDD Red -> Green)**
   - Update `packages/web/test/ticket04-v12-web-drafts.test.ts` (if any existing assertion expected `headers: null` on blank edit) and add `packages/web/test/ticket02-v13-provider-headers-and-shadcn.test.ts` verifying:
     - Blank `headersInput` + `clearHeaders: false` omits `headers` on update;
     - Blank `headersInput` + `clearHeaders: true` sends `headers: null`;
     - Non-empty `headersInput` sends parsed `headers` map;
     - Editing with blank `baseUrl` fails validation with `"Name and Base URL are required."`.
   - Add `packages/web/test/ticket02-v13-provider-headers-and-shadcn.browser.test.tsx` (`@vitest/browser-playwright`) verifying:
     - `CustomProvidersPanel` editing a provider with saved `headerNames` displays saved header names and `custom-provider-clear-headers` `<Checkbox>`, preserves headers when unchecked/blank, and clears headers when checked;
     - `SentinelAuditPanel` and `ApprovalHistoryItem` render with `shadcn/ui` `<Card>` / `<Button>` primitives, pass revoke/toggle callbacks cleanly, and leak zero CJK in `en` locale.

## Acceptance Criteria

- [x] Editing a custom provider with blank Headers omits `headers` (preserving Vault headers); checking `custom-provider-clear-headers` sends `headers: null`; entering new headers replaces them; blank `baseUrl` on edit is rejected client-side.
- [x] `packages/web/src/components/views/settings-view.tsx` stays `<= 203` lines; `SentinelAuditPanel` uses `<Card variant="glass" asChild>` and `ApprovalHistoryItem` expanded controls use `<Button>`.
- [x] All new keys are canonical English with full `zh-CN` coverage (`i18n-coverage.test.ts` and `[i18n-keys]` pass).
- [x] New unit/browser tests and all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T11:17:44.653Z] Integrated at 428176c via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
