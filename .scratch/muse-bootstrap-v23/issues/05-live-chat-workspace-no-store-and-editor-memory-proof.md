# Ticket #05: Live Verification Expansion to 55 Checks (Complete Chat/Workspace `no-store` + DocumentEditor Markdown Security & Memory Lifecycle)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Spec:** `.scratch/muse-bootstrap-v23/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Expand `scripts/verify-muse.mjs` from 53 to 55 Live Checks (53 Screenshots `01`–`53`)**:
   - **Check 54 — `feature.chat_workspace_no_store_complete`** (`52-chat-workspace-no-store.png`):
     - Verify authenticated `Cache-Control: no-store` across all newly covered Chat & Workspace endpoints: `GET /api/threads`, `GET /api/activities`, `GET /api/goals`, `GET /api/feed`, `GET /api/ideas`, `GET /api/artifacts`, `GET /api/routines`, and `GET /api/settings/memory`;
     - Probe `4xx` error paths (`GET /api/threads?archived=bogus` -> `400 VALIDATION_ERROR`, `GET /api/runs/verify-v23-nonexistent` -> `404`, `GET /api/artifacts/verify-v23-nonexistent` -> `404`, `GET /api/routines/verify-v23-nonexistent` -> `404`) and prove `Cache-Control: no-store` is enforced on every error response;
     - Capture `52-chat-workspace-no-store.png` on a clean live workspace surface and verify `pageErrors === 0 && consoleErrors === 0`.
   - **Check 55 — `feature.editor_markdown_security_and_memory_lifecycle`** (`53-editor-markdown-and-memory-lifecycle.png`):
     - Open System Files -> create/edit a temporary workspace Markdown document (e.g. `verify-v23-editor-security.md`) in the real fullscreen `DocumentEditor` containing a safe `https://example.com/muse-v23-ok` link, a safe `/docs` link, a protocol-relative `[proto-rel](//evil.com/phish)` link, a `[bad-js](javascript:alert(1))` link, and an unsafe `![bad-mailto](mailto:evil@example.com)` image; verify in the live rendered editor DOM that only safe `href`s exist (zero `//evil.com`, zero `javascript:`, zero `<img src^="mailto:">`); clean up the temporary workspace file in `finally` and verify `404` afterward;
     - Navigate to Memory View, verify live create -> pin -> edit -> delete lifecycle through the real UI (asserting localized single-translated `memory-notice` text and zero stray test memories after cleanup), capture `53-editor-markdown-and-memory-lifecycle.png`, and ensure `finally` always removes any created test memory/file cleanly with bounded click timeouts (`{ timeout: 2_000 }`).
   - Record both checks' structured evidence under `report.evidence` and maintain `runtime.no_page_errors` (`pageErrors: 0, consoleErrors: 0`).
2. **Encode Verification Guardrails & Synchronize Current-State Docs**:
   - Add `[verify-chat-workspace-no-store]` and `[verify-editor-markdown-memory]` in `scripts/loop/check-guardrails.mjs` asserting required API & error probes, DocumentEditor protocol-relative/mailto-image checks, Memory lifecycle assertions, screenshots `52` and `53`, and `finally` cleanup verification.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/*.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so check count (**55**), all 55 check IDs, all `evidence.*` keys, and all guard IDs stay bidirectionally synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.

## Acceptance Criteria

- [x] `pnpm run verify:muse` passes **55/55** checks with `pageErrors = 0`, `consoleErrors = 0`, screenshots `01`–`53`, and zero stray test files or memories.
- [x] `[verify-chat-workspace-no-store]` and `[verify-editor-markdown-memory]` are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` pass with 0 violations.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass.

## Resolution
- [2026-12-30T00:43:20.584Z] Integrated at b3509c1 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
