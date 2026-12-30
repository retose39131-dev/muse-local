# Ticket #01: Sentinel Proxy Audit Redaction & `no-store` Responses + Attachment Upload Rollback & Atomic Link

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v25/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Harden Sentinel Proxy Audit Redaction & Proxy Wire Responses (`packages/control-plane/src/sentinel/proxy-headers.ts`)**:
   - Note: `packages/control-plane/src/sentinel/proxy-headers.ts` is an onboarded v25 ratchet file (`maxLines: 304`). Keep `proxy-headers.ts <= 304` lines (you may extract a clean focused helper module such as `packages/control-plane/src/sentinel/proxy-audit-sanitize.ts` re-exported by `proxy-headers.ts` so `proxy-headers.ts` stays comfortably under `304`, without changing `ratchet-limits.json` yet — Wave 2 Ticket #03 will complete full decomposition and tighten the ratchet).
   - **Sensitive header redaction (`sanitizeHeadersForAudit`)**:
     - Normalize header names via `key.toLowerCase()` before checking sensitivity.
     - Expand sensitive header coverage to include `authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`, `api-key`, `x-auth-token`, `x-csrf-token`, `x-xsrf-token`, `x-session-token`, `x-access-token`, `x-muse-session`, `x-webhook-secret`, plus a sensitive-name matcher `/^(?:x-)?(?:api|auth|access|refresh|session|csrf|xsrf|secret|private|webhook)[-_]?(?:key|token|secret|password)$/i`.
     - **Close the mixed-token sensitive-header leak**: currently `if (SENSITIVE_HEADERS.has(key) && !hadToken) value = "[redacted]";` leaves adjacent real credentials exposed when a Stand-in Token also appears in the same header (e.g. `Cookie: session=REAL_SECRET; tok=<standin>` or `Authorization: Bearer <standin> REAL_SECRET`). When a sensitive header contains a Stand-in Token, collapse it safely to `"[stand-in-token] [redacted]"` (or `"[stand-in-token]"` only if the entire trimmed value equaled the token or `Bearer <token>` / `Basic <token>` with no trailing secret), ensuring adjacent real credentials never leak into audit logs or approval cards.
   - **Audit URL & Body sanitization (`buildAuditParams`)**:
     - Add `sanitizeUrlForAudit(url, tokens)` that strips URL userinfo (`username`/`password`) via `new URL` (preserving path/query/hash safely, and handling non-URL strings fail-closed) and replaces any Stand-in Token substrings (including `encodeURIComponent(token)` forms) with `"[stand-in-token]"`.
     - Sanitize `params.body` by replacing Stand-in Token substrings with `"[stand-in-token]"` before applying the 512-character truncation limit.
   - **Safe body-limit abort & `Cache-Control: no-store` on proxy responses**:
     - In `readRequestBody(req, limit)`, once `total > limit`, detach listeners (`data`/`end`/`error`), clear buffered `chunks.length = 0`, and resume/drain cleanly while rejecting with `BodyTooLargeError(limit)` so oversized payloads cannot accumulate in memory.
     - Set `Cache-Control: no-store` in both `sendJsonResponse()` and `sendRawSocketResponse()` so blocked/error proxy responses are never cached.
2. **Harden Attachment Upload Atomicity & Conditional Linking (`packages/control-plane/src/chat/attachment-service.ts`)**:
   - Note: `packages/control-plane/src/chat/attachment-service.ts` is an onboarded v25 ratchet file (`maxLines: 296`). Keep `attachment-service.ts <= 296` lines (Wave 2 Ticket #03 will decompose it to `<= 260`).
   - In `AttachmentService.upload()`, wrap the SQLite `this.db.insert(attachments)...` step in `try / catch`: if DB persistence throws after the Sandbox file was written, best-effort delete the newly written file via `await this.sandbox.deleteFile?.(workspacePath).catch(() => {})` before rethrowing the original error so no orphaned workspace file remains.
   - In `AttachmentService.linkToMessage(attachmentIds, messageId)`, deduplicate `attachmentIds` and scope the `UPDATE` with `and(inArray(attachments.id, uniqueIds), isNull(attachments.messageId))` so concurrent callers cannot overwrite an attachment already linked to another message.
3. **Structural Guardrail & TDD Tests**:
   - Encode `[proxy-audit-and-attachment-atomicity]` in `scripts/loop/check-guardrails.mjs` verifying:
     - `proxy-headers.ts` (or its imported `proxy-audit-sanitize.ts` helper) case-insensitively redacts sensitive headers even when mixed with Stand-in Tokens, sanitizes URL userinfo/tokens and body tokens in `buildAuditParams()`, and sets `Cache-Control: no-store` in `sendJsonResponse()` and `sendRawSocketResponse()`;
     - `attachment-service.ts` cleans up `workspacePath` via `deleteFile` when `upload()` DB insertion throws, and guards `linkToMessage()` with `isNull(attachments.messageId)`.
   - Document `[proxy-audit-and-attachment-atomicity]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[guard-doc-sync]` passes.
   - Write zero-`as` TDD tests in `packages/control-plane/test/ticket01-v25-proxy-and-attachment-security.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) covering:
     - Mixed sensitive headers (`Cookie`, `Authorization`, `X-CSRF-Token`, mixed-case `X-Api-Key`), URL userinfo + query Stand-in Tokens (raw and percent-encoded), body Stand-in Tokens, `readRequestBody` overshoot cleanup, and `Cache-Control: no-store` on `sendJsonResponse` & `sendRawSocketResponse`;
     - `AttachmentService.upload()` DB failure triggers `sandbox.deleteFile(workspacePath)` cleanup and rethrows original error (and tolerates missing `deleteFile` or cleanup error without masking the DB error);
     - `AttachmentService.linkToMessage()` does not steal an attachment already linked to an earlier message.

## Acceptance Criteria

- [x] `sanitizeHeadersForAudit()`, `buildAuditParams()`, `readRequestBody()`, `sendJsonResponse()`, and `sendRawSocketResponse()` are hardened while `proxy-headers.ts <= 304` lines and zero existing exports break.
- [x] `AttachmentService.upload()` rolls back orphaned Sandbox files on DB error and `linkToMessage()` enforces `isNull(attachments.messageId)` while `attachment-service.ts <= 296` lines.
- [x] `[proxy-audit-and-attachment-atomicity]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `packages/control-plane/test/ticket01-v25-proxy-and-attachment-security.test.ts` passes cleanly under `[control-plane-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T05:54:17.080Z] Integrated at 7e7a37a via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
