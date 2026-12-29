# Ticket #01: Vault/Credentials `Cache-Control: no-store`, Stand-in Input Validation & Vault/Passkey Hook Concurrency

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v19/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Control Plane secret-route `Cache-Control: no-store` & Stand-in Token input hardening**:
   - In `packages/control-plane/src/http/routes/sentinel-security-routes.ts`, enforce `Cache-Control: no-store` on `/api/credentials`, `/api/credentials/*` (explicitly covering `GET /api/credentials`, `POST /api/credentials`, `PUT /api/credentials/:credentialId`, `DELETE /api/credentials/:credentialId`, and plaintext `POST /api/credentials/:credentialId/reveal`), and `/api/sentinel/standin-tokens`, `/api/sentinel/standin-tokens/*` (explicitly covering `GET`, `POST`, `DELETE`).
   - In `packages/control-plane/src/sentinel/standin-service.ts`, validate trimmed `label`, `vaultScope`, and `vaultName` in `StandInTokenService.create()` so empty or whitespace-only values throw `AppError(400, "VALIDATION_ERROR", ...)` before inserting a row.
2. **Web `useVaultSettings` & `VaultSettingsPanel` concurrency and notice hygiene**:
   - In `packages/web/src/hooks/use-vault-settings.ts`, add `loadSeqRef` incremented on initial load, unmount, `createToken`, and `deleteToken` so a late initial `Promise.all` cannot overwrite newly created or deleted Stand-in Tokens; track `deletingId: string | null` alongside `busy` so the active delete button reflects busy state accurately.
   - In `packages/web/src/components/settings/vault-settings-panel.tsx`, remove redundant double-translation `{t(notice.text)}` -> `{notice.text}` (keeping `useVaultSettings` as the single translation point), wire `aria-busy={deletingId === token.id}` and `<Spinner />` when deleting a Stand-in Token while preserving `data-testid="standin-delete"`, `[shadcn-button-icon]`, and zero full-token leaks in the DOM.
3. **Web `usePasskeys` StrictMode, sequence & synchronous busy-lock hardening**:
   - In `packages/web/src/hooks/use-passkeys.ts`, add StrictMode-safe `mountedRef` (resetting `mountedRef.current = true` inside effect setup and `false` on cleanup), `loadSeqRef` (preventing stale initial `GET /api/auth/passkeys` from overwriting mutations or updating after unmount), and synchronous `busyRef` locking across `handleRegister`, `commitRename`, and `handleDelete` so same-tick double clicks cannot fire duplicate WebAuthn/API requests.
4. **Structural Guardrail (`[vault-passkey-security]`)**:
   - Encode `[vault-passkey-security]` in `scripts/loop/check-guardrails.mjs` asserting `Cache-Control: no-store` on credential and Stand-in Token routes in `sentinel-security-routes.ts`, non-blank validation in `standin-service.ts`, `loadSeqRef`/`mountedRef`/`busyRef` in `use-vault-settings.ts` and `use-passkeys.ts`, and single-translation `{notice.text}` + `aria-busy` in `vault-settings-panel.tsx`.
   - Document `[vault-passkey-security]` under `## Hard Guards` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
5. **TDD Behavior Coverage**:
   - Control Plane unit/HTTP tests (`packages/control-plane/test/ticket01-v19-vault-no-store.test.ts`): verify `Cache-Control: no-store` on `/api/credentials`, `/api/credentials/:id/reveal`, and `/api/sentinel/standin-tokens*`, plus HTTP 400 validation on whitespace-only Stand-in Token `label`/`vaultScope`/`vaultName`.
   - Web unit tests (`packages/web/test/ticket01-v19-vault-and-passkeys.test.ts`): verify `useVaultSettings` stale initial load suppression, `deletingId`, double-submit blocking, and StrictMode/unmount safety; verify `usePasskeys` StrictMode mount/unmount safety, stale initial load suppression after register/rename/delete, and same-tick `busyRef` deduplication.
   - Browser tests (`packages/web/test/ticket01-v19-vault-and-passkeys.browser.test.tsx`): render `VaultSettingsPanel` in real Chromium verifying Stand-in Token create/delete busy feedback (`aria-busy` + `<Spinner />`), single-translated notice, and zero full-token DOM leaks.

## Acceptance Criteria

- [x] `GET/POST/PUT/DELETE /api/credentials*`, `POST /api/credentials/:credentialId/reveal`, and `GET/POST/DELETE /api/sentinel/standin-tokens*` all return `Cache-Control: no-store`.
- [x] `StandInTokenService.create()` rejects whitespace-only `label`, `vaultScope`, or `vaultName` with HTTP 400 `VALIDATION_ERROR`.
- [x] `useVaultSettings` and `usePasskeys` enforce StrictMode-safe `mountedRef`, `loadSeqRef`, and synchronous `busyRef`; `VaultSettingsPanel` renders `{notice.text}` without double-translation and exposes `aria-busy` on active delete.
- [x] `[vault-passkey-security]` is enforced by `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v19 --base main` all pass.

## Resolution
- [2026-12-29T08:11:24.834Z] Integrated at a18467e via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
