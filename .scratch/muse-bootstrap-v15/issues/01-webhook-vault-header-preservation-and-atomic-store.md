# Ticket #01: Notification Webhook Editing, Tri-State Vault Header Preservation, Atomic Store & Shared Header Parser

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. `WebhookStore` (`packages/control-plane/src/notifications/webhook-store.ts`) writes/deletes Vault secrets and `notification_webhooks` rows in separate autocommit statements across `createWebhook()`, `updateWebhook()`, and `deleteWebhook()`, so a mid-operation failure can leave Vault secrets out of sync with SQLite metadata.
2. Three separate Web modules (`model-providers-draft.ts`, `mcp-connector-draft.ts`, and `web-push-client.ts`) duplicate Vault header parsing logic.
3. `WebhookSectionCard` and `useNotificationWebhooks` only support creating webhooks—there is no edit flow, no tri-state Vault header preservation (`undefined` preserves, `null` clears via explicit `<Checkbox>`, non-empty replaces), and no strict rejection of malformed header lines or empty JSON objects `{}` on webhook submission.

## Scope & Implementation Plan

1. **Atomic Control Plane `WebhookStore`** (`packages/control-plane/src/notifications/webhook-store.ts`):
   - Wrap Vault writes/deletes and `notification_webhooks` row insert/update/delete inside synchronous `this.db.transaction(() => { ... })` blocks in `createWebhook()`, `updateWebhook()`, and `deleteWebhook()`.
   - Preserve exact tri-state behavior in `updateWebhook()` (`request.headers === undefined` preserves existing Vault headers and `headerNames`; `request.headers === null` deletes Vault headers and sets `headerNames: []`; non-empty record replaces both).
2. **Shared Vault Header Parser & Strict Webhook Draft Module**:
   - Extract `packages/web/src/lib/vault-headers.ts` exporting `parseVaultHeadersInput(raw: string, t?: Translate): Record<string, string>` (handling JSON object and `Name: Value` lines, rejecting non-object JSON, non-string values, missing `:`, and empty keys).
   - Reuse `parseVaultHeadersInput` in `packages/web/src/lib/model-providers-draft.ts` (`parseHeadersInput`), `packages/web/src/lib/mcp-connector-draft.ts` (`parseMcpHeadersInput`), and `packages/web/src/lib/web-push-client.ts` (if exported there) with zero behavior regressions or broken exports.
   - Add `packages/web/src/lib/webhook-draft.ts` exporting:
     - `WebhookDraftInput`, `ValidatedWebhookDraft`, `WebhookDraftValidation`
     - `validateWebhookDraft(input, t)` requiring non-empty `name`, valid `http://` or `https://` `url`, parsing `headersText` via `parseVaultHeadersInput`, and rejecting non-empty `headersText` that parses to `{}` (e.g. `"{}"`) with an explicit error;
     - `buildWebhookCreateRequest(validated)` (omitting `headers` when empty);
     - `buildWebhookUpdateRequest(validated)` (omitting `headers` when blank & `!clearHeaders`, sending `headers: null` when blank & `clearHeaders === true`, sending parsed map when headers entered; sending `template: validated.template || null`).
3. **Hook & Presentational UI Upgrade** (`packages/web/src/hooks/use-notification-webhooks.ts`, `packages/web/src/hooks/use-notifications.ts`, `packages/web/src/components/views/notification-settings-panel.tsx`, `packages/web/src/components/notifications/webhook-section-card.tsx`):
   - Extend `useNotificationWebhooks` with `editingId`, `editingHeaderNames`, `clearHeaders`, `setClearHeaders`, `beginEditWebhook(webhook)`, `cancelEditWebhook()`, `handleSubmitWebhook(event)` (creating or updating depending on `editingId`), `mountedRef`, `loadSeqRef`, synchronous `busyRef`, clearing `clearHeaders` when replacement `headersText` is typed, and resetting edit form when deleting the currently edited webhook.
   - Wire these cleanly through `useNotifications` and `NotificationSettingsPanel` while keeping `use-notifications.ts <= 237` lines and `notification-settings-panel.tsx <= 159` lines (e.g., expose a cohesive `webhookForm` / `webhookActions` object or keep props concise).
   - Update `WebhookSectionCard` (pure presentational, zero `api.*` imports):
     - Add `data-editing={editingId ? "true" : "false"}` and `aria-busy={submitting}` on `webhook-form`;
     - Add `webhook-edit` button on each webhook card and `webhook-edit-cancel` button in edit mode;
     - When editing a webhook with `editingHeaderNames.length > 0`, show saved Vault header note (`Saved Vault headers: {headers} — leave blank to keep them.` with `editingHeaderNames.join(", ")`) and `<Field orientation="horizontal" disabled={clearHeadersDisabled}>` containing `<Checkbox id="webhook-clear-headers" testId="webhook-clear-headers" ... />` + `<FieldLabel>`;
     - Render `<Spinner data-icon="inline-start" />` on submit during create/update; keep all translation keys canonical English (add any missing Simplified Chinese keys in `packages/web/src/lib/i18n-zh-extra.ts`).
4. **Structural Guardrail** (`scripts/loop/check-guardrails.mjs` & `.agents/skills/muse-bootstrap-loop/SKILL.md`):
   - Add `[webhook-header-preservation]` checking `webhook-draft.ts` (`validateWebhookDraft`, `buildWebhookUpdateRequest` tri-state), `WebhookStore.updateWebhook()` (`request.headers !== undefined` + `this.db.transaction(`), and `webhook-section-card.tsx` (comment-stripped `<Card`, `webhook-clear-headers`, `<Checkbox`, `editingHeaderNames.join`); document `[webhook-header-preservation]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.

## Acceptance Criteria

- [x] `WebhookStore.createWebhook()`, `updateWebhook()`, and `deleteWebhook()` run Vault secret mutations and SQLite row mutations atomically inside `this.db.transaction()`.
- [x] `packages/web/src/lib/vault-headers.ts` is the single shared parser used by `model-providers-draft.ts`, `mcp-connector-draft.ts`, and `webhook-draft.ts` with all existing tests passing.
- [x] `validateWebhookDraft()` and `buildWebhookUpdateRequest()` enforce strict validation (rejecting malformed lines and `"{}"`) and tri-state Vault header semantics (preserve / clear / replace).
- [x] `WebhookSectionCard` supports editing existing webhooks (`webhook-edit`, `webhook-edit-cancel`, saved Vault header note, `webhook-clear-headers` `<Checkbox>`, `aria-busy`, `<Spinner>`) under strict `[isolation]` and `[i18n-keys]`, with `use-notifications.ts <= 237` and `notification-settings-panel.tsx <= 159`.
- [x] `[webhook-header-preservation]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Behavior tests cover backend atomic transaction + tri-state preservation (`packages/control-plane/test/ticket01-v15-webhook-header-preservation.test.ts`), pure draft unit tests (`packages/web/test/ticket01-v15-webhook-header-preservation.test.ts`), and `@vitest/browser-playwright` edit/preserve/clear/delete/unmount tests (`packages/web/test/ticket01-v15-webhook-header-preservation.browser.test.tsx`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T18:53:04.491Z] Integrated at a7ab0d6 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
