# Ticket #05: Live Verification Expansion to 57 Checks (DocumentEditor Paste XSS Defense + Data Export Feed URL Sanitization & API 404 Fallback `no-store`)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Spec:** `.scratch/muse-bootstrap-v24/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Expand `scripts/verify-muse.mjs` from 55 to 57 Live Checks (55 Screenshots `01`–`55`)**:
   - **Check 56 — `feature.document_editor_paste_sanitization`** (`54-document-editor-paste-sanitization.png`):
     - Create and open a temporary workspace Markdown file (e.g. `verify-v24-paste-security.md`) in the real fullscreen `DocumentEditor`;
     - Dispatch a real browser `ClipboardEvent("paste")` on `[data-testid="document-editor-content"]` carrying malicious `text/html`: `<p>Safe prefix <a href="https://example.com/paste-ok">good-paste-link</a> <a href="javascript:alert(1)">bad-paste-link</a></p><img src="x" onerror="window.__musePasteXss=1" alt="xss-img"><script>window.__musePasteXss=2</script>`;
     - Assert `window.__musePasteXss === undefined`, zero `<script>` elements, zero `[onerror]` attributes, zero `javascript:` `href`s, zero `<img>` with unsafe `src` inside `[data-testid="document-editor-content"]`, while `good-paste-link` (`https://example.com/paste-ok`) and plain degraded text `bad-paste-link` survive cleanly;
     - Save the document and verify via `GET /api/sandbox/files/content` that the persisted Markdown contains `https://example.com/paste-ok` and zero `javascript:`/`<script>`/`onerror` strings;
     - Capture `54-document-editor-paste-sanitization.png`, and in `finally` close the editor (bounded `{ timeout: 2_000 }`) and delete the temporary workspace file (bounded `{ timeout: 5_000 }`), asserting both `deleteStatus === 204` and `getAfterStatus === 404`.
   - **Check 57 — `feature.data_export_feed_sanitization_and_api_fallback_no_store`** (`55-data-export-and-fallback-no-store.png`):
     - Probe authenticated unknown API fallback `GET /api/verify-v24-nonexistent-route` and assert `status === 404`, `error.code === "NOT_FOUND"`, and `Cache-Control: no-store`;
     - Probe `GET /api/data/export` and assert `status === 200`, `Cache-Control: no-store`, `Content-Disposition: attachment` (`muse-export.json`), zero plaintext secret leaks, and every exported `feed` entry has `url === null` or an `http:`/`https:` URL (zero `javascript:`/`data:` schemes);
     - Navigate to Settings -> Data Controls, verify the Data Controls export/memory/reset cards render cleanly with zero console/page errors, capture `55-data-export-and-fallback-no-store.png`, and close Settings cleanly in `finally` (`{ timeout: 2_000 }`).
   - Record both checks' structured evidence under `report.evidence` and keep `runtime.no_page_errors` at `pageErrors: 0, consoleErrors: 0`.
2. **Encode Verification Guardrails & Synchronize Current-State Docs**:
   - Add `[verify-editor-paste-security]` and `[verify-data-export-and-fallback-no-store]` in `scripts/loop/check-guardrails.mjs` asserting paste XSS probes, DOM/persisted assertions, fallback 404 `no-store` probe, export feed URL verification, screenshots `54` and `55`, and bounded `finally` cleanup assertions (`deleteStatus === 204`, `getAfterStatus === 404`).
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/*.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so check count (**57**), all 57 check IDs, all `evidence.*` keys, and all guard IDs stay bidirectionally synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.

## Acceptance Criteria

- [x] `pnpm run verify:muse` passes **57/57** checks with `pageErrors = 0`, `consoleErrors = 0`, screenshots `01`–`55`, and zero stray test files or leaks.
- [x] `[verify-editor-paste-security]` and `[verify-data-export-and-fallback-no-store]` are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` pass with 0 violations.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass.

## Resolution
- [2026-12-30T04:20:54.010Z] Integrated at 67764b7 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
