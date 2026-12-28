# Ticket #01: Web Search Vault API Key Tri-State Preservation, Atomic Store & shadcn/ui Hygiene

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. Custom Providers (v13), MCP Connectors (v14), and Notification Webhooks (v15) all support tri-state Vault secret preservation (omit to preserve, `null` via explicit `<Checkbox>` to clear, non-empty value to replace) and atomic SQLite+Vault transactions, whereas Web Search settings (`SearchSettingsService` in `packages/control-plane/src/web/search-settings.ts` and `searchSettingsUpdateRequestSchema` in `packages/shared/src/search.ts`) still have no way to delete a saved Tavily/Brave Vault API key and write Vault secrets before updating SQLite outside a transaction.
2. `useSearchSettings` (`packages/web/src/hooks/use-search-settings.ts`) lacks `mountedRef` protection and a synchronous `busyRef` guard across `save()` and `testConnection()`, allowing overlapping requests and post-unmount state updates.
3. `SearchSettingsCard` (`packages/web/src/components/settings/search-settings-card.tsx`) and `OwnerTimezoneCard` (`packages/web/src/components/settings/owner-timezone-card.tsx`) violate `shadcn/ui` button-icon conventions by passing `className="size-3.5"` on `<Spinner>` / Lucide icons inside `<Button>` instead of `data-icon="inline-start"` and omit `aria-busy`.

## Scope & Implementation Plan

1. **Tri-State Shared Search Schema** (`packages/shared/src/search.ts`):
   - Allow `apiKey`, `tavilyApiKey`, and `braveApiKey` in `searchSettingsUpdateRequestSchema` to be `z.string().trim().min(1).max(1_000).nullable().optional()` so:
     - `undefined` preserves the stored Vault key;
     - `null` explicitly deletes the stored Vault key;
     - a non-empty string writes/replaces the Vault key;
     - an empty or whitespace-only string `""` / `"   "` still fails validation with HTTP 400.
2. **Atomic Control Plane `SearchSettingsService.update()`** (`packages/control-plane/src/web/search-settings.ts`):
   - Perform all input validation (provider, SearXNG URL, non-empty trimmed key check, `apiKey` provider eligibility) before mutating state.
   - Wrap all Vault mutations (`this.vault.putSecret(...)` / `this.vault.deleteSecret(...)`) and the `searchSettings` SQLite upsert inside a single synchronous `this.db.transaction(() => { ... })` block so a DB trigger/constraint error rolls back any Vault write or delete atomically.
   - When `value === null`, delete the Vault secret (`this.vault.deleteSecret(SEARCH_SECRET_SCOPE, keyProvider)`), leaving `configured: false`, `hasApiKey: false`, `apiKeyMasked: null` for that provider.
   - Preserve existing `getSettings()`, `getApiKey()`, `search()`, `previewAction()`, and `test()` contracts.
3. **Web Hook & Presentational `shadcn/ui` Upgrade** (`packages/web/src/hooks/use-search-settings.ts`, `packages/web/src/components/settings/search-settings-card.tsx`, `packages/web/src/components/settings/owner-timezone-card.tsx`, `packages/web/src/components/settings/general-settings-panel.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`):
   - Extract or colocate pure draft/request builder helpers (`buildSearchSettingsUpdateRequest` / `packages/web/src/lib/search-settings-draft.ts` if helpful) so tri-state semantics (`undefined` preserves, `null` clears when `clearApiKey === true` and draft is blank, non-empty draft replaces) are pure and unit-tested.
   - Update `useSearchSettings`:
     - Add `clearApiKey` and `setClearApiKey`; automatically reset `clearApiKey` to `false` whenever `provider` changes or non-empty `apiKeyDraft` is typed, and after a successful `save()` or `testConnection()`.
     - Add `mountedRef` and synchronous `busyRef` shared across `save()` and `testConnection()` (rejecting concurrent clicks synchronously and guarding every state update after unmount).
     - Treat `clearApiKey` as dirty in `testConnection()` if saving before testing (or require saved state cleanly).
   - Update `SearchSettingsCard` (pure presentational, zero `api.*` imports):
     - Accept `clearApiKey: boolean` and `onClearApiKeyChange: (next: boolean) => void` (defaulting safely or wired from `GeneralSettingsPanel` while keeping `general-settings-panel.tsx <= 417` lines).
     - When `needsApiKey && activeKey?.configured`, render saved Vault key guidance and `<Field orientation="horizontal" disabled={clearKeyDisabled}>` containing `<Checkbox id="search-clear-api-key" testId="search-clear-api-key" checked={clearApiKey} disabled={clearKeyDisabled} onCheckedChange={onClearApiKeyChange} ariaLabel={t("Clear saved API key")} />` + `<FieldLabel>` (disabled when `apiKeyDraft.trim().length > 0 || saving || testing`).
     - Add `aria-busy={saving}` / `aria-busy={testing}` on action buttons and disable inputs/select while `saving || testing`.
     - Replace `<Spinner className="size-3.5" />` and `<Save className="size-3.5" />` / `<CheckCircle2 className="size-3.5" />` inside `<Button>` with `<Spinner data-icon="inline-start" />`, `<Save data-icon="inline-start" />`, `<CheckCircle2 data-icon="inline-start" />` (same cleanup in `OwnerTimezoneCard`).
     - Keep all translation keys canonical English and add any new Simplified Chinese translations in `packages/web/src/lib/i18n-zh-extra.ts`.
4. **Structural Guardrail** (`scripts/loop/check-guardrails.mjs` & `.agents/skills/muse-bootstrap-loop/SKILL.md`):
   - Encode `[search-key-preservation]` verifying `search-settings.ts` wraps `update()` Vault+SQLite mutations in `this.db.transaction(` with explicit `deleteSecret` on `null`, and `search-settings-card.tsx` renders `search-clear-api-key` + `<Checkbox` + `aria-busy` + `<Spinner data-icon="inline-start"`.
   - Document `[search-key-preservation]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.

## Acceptance Criteria

- [x] `searchSettingsUpdateRequestSchema` accepts `null` for `apiKey` / `tavilyApiKey` / `braveApiKey` while rejecting empty/whitespace strings.
- [x] `SearchSettingsService.update()` runs Vault put/delete and SQLite upsert atomically inside `this.db.transaction()`, rolling back Vault changes on DB failure and preserving/replacing/clearing keys accurately.
- [x] `useSearchSettings` enforces `mountedRef`, synchronous `busyRef` concurrency locking across `save()` and `testConnection()`, and tri-state `clearApiKey` semantics.
- [x] `SearchSettingsCard` renders `search-clear-api-key` `<Checkbox>` when a Vault key is stored, disables it when typing a replacement key, and both `SearchSettingsCard` and `OwnerTimezoneCard` use `aria-busy` + `data-icon="inline-start"` on button icons/spinners with `general-settings-panel.tsx <= 417` lines.
- [x] `[search-key-preservation]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Behavior tests cover Control Plane atomic rollback & HTTP tri-state preservation (`packages/control-plane/test/ticket01-v16-search-vault-key-preservation.test.ts`), Web hook/draft unit tests (`packages/web/test/ticket01-v16-search-vault-key-preservation.test.ts`), and `@vitest/browser-playwright` UI/i18n tests (`packages/web/test/ticket01-v16-search-vault-key-preservation.browser.test.tsx`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T22:06:19.054Z] Integrated at 75318b9 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
