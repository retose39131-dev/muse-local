# Ticket #05: Live Verification Expansion to 51 Checks (Attachment Sandbox, Full API `no-store` & Bilingual System Files Proof)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Spec:** `.scratch/muse-bootstrap-v21/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

1. **Expand `scripts/verify-muse.mjs` from 49 to 51 Live Checks (Screenshots `01`–`49`)**:
   - **Check 50 — `feature.attachment_sandbox_and_api_no_store`** (evidence key `evidence.attachmentSandboxAndApiNoStore`, screenshot `screenshots/48-attachment-and-api-no-store.png`):
     - Create an ephemeral side Thread, upload an active-content HTML or SVG attachment via `POST /api/threads/:threadId/attachments`, and fetch `GET /api/attachments/:attachmentId/raw` (without `?download=1`), asserting `status: 200`, `x-content-type-options` includes `nosniff`, `content-security-policy` equals `sandbox; default-src 'none'`, `cache-control` includes `no-store`, and `content-disposition` starts with `attachment`.
     - Probe unauthenticated requests (no session cookie) against `/api/settings/models` and `/api/connectors/mcp`, asserting HTTP `401` with `Cache-Control: no-store`.
     - Probe authenticated requests against `/api/approvals`, `/api/sentinel/policies`, `/api/sentinel/audit`, and `/api/memories`, asserting `status: 200` and `Cache-Control: no-store`, capture `48-attachment-and-api-no-store.png`, and delete the temporary thread (and verify zero stray attachments/threads) in `finally` with `pageErrors: 0` and `consoleErrors: 0`.
   - **Check 51 — `feature.system_files_bilingual_and_single_notice`** (evidence key `evidence.systemFilesBilingualAndSingleNotice`, screenshot `screenshots/49-system-files-bilingual-and-notices.png`):
     - Create an ephemeral workspace subdirectory (e.g. via Sandbox file write `verify-v21-dir/note.txt` cleaned up in `finally`), call `GET /api/system-files`, and assert the directory entry carries locale-neutral `"Sandbox workspace directory"` (zero hardcoded Chinese in the API payload).
     - In the real browser, visit System Files in `zh-CN` and verify the directory renders `"沙箱工作区目录"`, switch locale to `en`, verify the same directory renders `"Sandbox workspace directory"` with zero leaked Chinese in its row, capture `49-system-files-bilingual-and-notices.png`, and restore `zh-CN` plus remove the ephemeral Sandbox directory in `finally` with verified cleanup and `pageErrors: 0` / `consoleErrors: 0`.
2. **Encode Structural Guardrails (`[verify-attachment-no-store]` & `[verify-bilingual-system-files]`)**:
   - Add `[verify-attachment-no-store]` and `[verify-bilingual-system-files]` in `scripts/loop/check-guardrails.mjs` asserting both new live checks, their evidence keys, screenshots `48` & `49`, key security/bilingual assertions, and `finally` cleanup paths exist in `scripts/verify-muse.mjs`.
3. **Synchronize Current-State Verification & Loop Skill Docs**:
   - Update `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/README.md`, `.agents/skills/verify-muse/features/security-and-sentinel.md`, `.agents/skills/verify-muse/features/main-chat-and-drawer.md`, `.agents/skills/verify-muse/features/visual-parity-audit.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so all 51 checks, 37 `evidence.*` keys, 49 screenshots (`01`–`49`), and all guard IDs stay 100% synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
4. **Live Proof Execution**:
   - Run `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm run verify:muse` end-to-end and verify 51/51 pass with `pageErrors: 0`, `consoleErrors: 0`, 0 `REDACTED_LEAK` matches, and all 49 non-empty screenshots.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` passes **51/51** live checks with `pageErrors: 0`, `consoleErrors: 0`, 49 non-empty screenshots (`01`–`49`), and clean `finally` restoration.
- [x] `[verify-attachment-no-store]` and `[verify-bilingual-system-files]` pass in `check-guardrails.mjs` and are documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` all pass across `.agents/skills/verify-muse/` and `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T17:52:50.217Z] Integrated at baaa178 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
