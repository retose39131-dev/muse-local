# Ticket #01: Attachment & Avatar Sandbox Headers, Full Sensitive API / `401` `Cache-Control: no-store` & Bilingual System Files Copy

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v21/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

1. **Unified Safe Download Sandbox Headers on Chat Attachments & Assistant Avatar**:
   - Wire `GET /api/attachments/:attachmentId/raw` (`packages/control-plane/src/http/routes/chat-routes.ts`, staying `<= 427` lines) to call `buildSafeDownloadHeaders()` from `packages/control-plane/src/http/content-headers.ts` with `download: download || !inlineSafe` (preserving the strict `inlineSafe` allowlist for raster images/PDF/audio/video while forcing `attachment` for everything else and for any active MIME/extension), adding `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, RFC 5987 filename encoding, and `Cache-Control: no-store`.
   - Harden `GET /api/assistant/avatar` (`packages/control-plane/src/http/routes/assistant-settings-routes.ts`) so responses always set `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, and `Cache-Control: no-store` (and force `Content-Disposition: attachment` via `buildSafeDownloadHeaders()` or active-content check if an active MIME type such as `image/svg+xml` or `text/html` is ever returned).
2. **Unauthenticated `401` & Remaining Sensitive API `Cache-Control: no-store` Coverage**:
   - In `registerAuthGuard()` (`packages/control-plane/src/http/routes/auth-routes.ts`, staying `<= 331` lines), set `c.header("Cache-Control", "no-store")` before returning `401 UNAUTHENTICATED`, closing the gap where unauthenticated `401` responses on routes registered after `registerAuthGuard()` omitted `no-store`.
   - Migrate `packages/control-plane/src/http/routes/sentinel-security-routes.ts` from its inline `setNoStore` middleware (which lacked `try/finally`) to shared `registerNoStorePaths(app, ["/api/sentinel/standin-tokens", "/api/sentinel/standin-tokens/*", "/api/credentials", "/api/credentials/*"])`, and update `[vault-passkey-security]` in `scripts/loop/check-guardrails.mjs` so it verifies `sentinel-security-routes.ts` via `checkSharedNoStoreRegistration()` (retaining the 10-fixture `checkNoStoreMiddlewareCoverage` self-test intact or upgrading cleanly).
   - Register `registerNoStorePaths()` before routes in:
     - `packages/control-plane/src/http/routes/sentinel-routes.ts` (staying `<= 131` lines): `/api/approvals`, `/api/approvals/*`, `/api/sentinel/policies`, `/api/sentinel/policies/*`;
     - `packages/control-plane/src/http/routes/sentinel-audit-routes.ts`: `/api/sentinel/audit`, `/api/sentinel/audit/*`, `/api/sentinel/simulate`;
     - `packages/control-plane/src/http/routes/workspace-routes.ts` (staying `<= 436` lines): `/api/memories`, `/api/memories/*`.
3. **Eliminate Server-Side Hardcoded Chinese Directory Description**:
   - Change `description: isDirectory ? "Sandbox 工作区目录" : null` in `packages/control-plane/src/system-files/system-files-workspace.ts` to locale-neutral English `"Sandbox workspace directory"`.
   - Ensure Web `packages/web/src/components/common/system-file-table.tsx` (or `system-files-workspace.tsx`) renders `entry.description` through `translateError()` / `t()` so `zh-CN` shows `"沙箱工作区目录"` (already present in `i18n-zh-extra.ts`) and `en` shows `"Sandbox workspace directory"` with zero leaked Chinese.
4. **Structural Guardrail (`[attachment-avatar-and-api-no-store]`) & TDD Tests**:
   - Add `[attachment-avatar-and-api-no-store]` in `scripts/loop/check-guardrails.mjs` verifying `buildSafeDownloadHeaders` in `chat-routes.ts`, sandbox + `nosniff` headers on `/api/assistant/avatar`, `no-store` inside `registerAuthGuard()` in `auth-routes.ts`, shared `registerNoStorePaths()` in `sentinel-security-routes.ts`, `sentinel-routes.ts`, `sentinel-audit-routes.ts`, and `workspace-routes.ts`, and zero hardcoded Chinese `"Sandbox 工作区目录"` in `system-files-workspace.ts`; document it in `.agents/skills/muse-bootstrap-loop/SKILL.md` (`[guard-doc-sync]`).
   - Write comprehensive TDD unit/integration tests covering HTML/SVG/PNG/PDF attachment raw headers, avatar headers, unauthenticated `401` `no-store` across `/api/settings/models` & `/api/connectors/mcp`, authenticated `no-store` on `/api/approvals`, `/api/sentinel/policies`, `/api/sentinel/audit`, `/api/memories` (including `400`/`404` responses), and locale-neutral System Files directory descriptions.

## Acceptance Criteria

- [x] `GET /api/attachments/:attachmentId/raw` uses `buildSafeDownloadHeaders()` with `nosniff`, `sandbox; default-src 'none'`, `no-store`, and strict attachment enforcement; `GET /api/assistant/avatar` sets `nosniff`, `sandbox; default-src 'none'`, and `no-store`.
- [x] Unauthenticated `401` responses from `registerAuthGuard()` and all Sentinel Security/Policies/Approvals/Audit/Memories routes return `Cache-Control: no-store` via shared `http/no-store.ts`.
- [x] `system-files-workspace.ts` emits `"Sandbox workspace directory"` and Web renders localized descriptions cleanly in both `zh-CN` and `en`.
- [x] `[attachment-avatar-and-api-no-store]` passes and is documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`; all existing ratchet ceilings (`chat-routes.ts <= 427`, `auth-routes.ts <= 331`, `sentinel-routes.ts <= 131`, `workspace-routes.ts <= 436`) hold.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T15:19:47.167Z] Integrated at a450bfd via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
