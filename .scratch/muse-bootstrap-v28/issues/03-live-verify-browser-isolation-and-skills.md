# Ticket #03: Live Verification Expansion to 69 Checks (Per-Thread Browser Isolation & Skills Catalog)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v28/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Add Check 69 (`feature.browser_thread_isolation_and_skills_catalog_live`) to `scripts/verify-muse.mjs`**:
   - Create a disposable side Thread (cleaned up in `finally` with bounded timeouts):
     - Query `GET /api/browser/state?threadId=main` and `GET /api/browser/state?threadId=<sideThreadId>` verifying both return HTTP `200` with `Cache-Control: no-store` and clean thread-scoped browser state (no leaked takeover or active browser session on the fresh side Thread);
     - Navigate the real UI to the fresh side Thread and assert zero floating/active browser cards bleed over from Main Chat;
     - Probe the authenticated Skills / system workspace catalog endpoints (inspect actual mounted Skills HTTP route in `packages/control-plane/src/http/routes/` first — e.g. `GET /api/skills` or `GET /api/system-files` / workspace catalog — asserting HTTP `200`, `Cache-Control: no-store`, and non-empty built-in skills / playbooks metadata with zero secret leaks);
     - Capture screenshot `screenshots/65-browser-thread-isolation-and-skills.png` and record `evidence.browserThreadIsolationAndSkills` in `report.json` with `pageErrors === 0 && consoleErrors === 0`.
2. **Guardrail & Bidirectional Skill Doc Synchronization**:
   - Encode `[verify-browser-isolation-and-skills]` in `scripts/loop/check-guardrails.mjs` verifying `scripts/verify-muse.mjs` defines `feature.browser_thread_isolation_and_skills_catalog_live`, records `evidence.browserThreadIsolationAndSkills`, queries thread-scoped `/api/browser/state?threadId=` and verifies `Cache-Control: no-store`, and captures `65-browser-thread-isolation-and-skills.png`.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/*.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` all pass with 69 live checks documented accurately.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` implements Check 69 (`feature.browser_thread_isolation_and_skills_catalog_live`), records `evidence.browserThreadIsolationAndSkills`, captures `screenshots/65-browser-thread-isolation-and-skills.png`, and cleans up its disposable side Thread in `finally`.
- [x] `[verify-browser-isolation-and-skills]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/muse-bootstrap-loop/SKILL.md` pass `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass cleanly.

## Resolution
- [2026-12-31T20:26:07.418Z] Integrated at c30c864 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
