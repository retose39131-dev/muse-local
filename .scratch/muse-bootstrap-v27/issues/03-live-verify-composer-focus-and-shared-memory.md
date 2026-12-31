# Ticket #03: Live Verification Expansion to 68 Checks (Composer Focus Retention & Cross-Thread Shared CJK Memory)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v27/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Add Check 68 (`feature.composer_focus_and_cross_thread_memory_live`) to `scripts/verify-muse.mjs`**:
   - Create a temporary Chinese `rule` memory via `POST /api/memories` (e.g. `category: "rule"`, `pinned: false`, Chinese standing rule content), and create a disposable side Thread (cleaned up alongside the temporary memory in `finally` with bounded timeouts).
   - Open the side Thread in the real UI, focus `[data-testid="chat-composer"]`, send a Chinese prompt (e.g. via Enter or clicking send) and verify:
     - Focus remains on `[data-testid="chat-composer"]` immediately after submit (`document.activeElement?.getAttribute("data-testid") === "chat-composer"`) — proving composer focus retention end-to-end in real Chromium;
     - The Run completes cleanly and the Control Plane injected the shared Chinese standing rule / CJK memory context across threads (verified against the live fixture LLM request capture or `GET /api/memories?q=...` CJK retrieval + completed transcript);
     - Sending a slash command (`/status`) also preserves focus inside `[data-testid="chat-composer"]`.
   - Capture screenshot `screenshots/64-composer-focus-and-shared-memory.png` and record `evidence.composerFocusAndSharedMemory` in `report.json` with `pageErrors === 0 && consoleErrors === 0`.
2. **Guardrail & Bidirectional Skill Doc Synchronization**:
   - Encode `[verify-composer-focus-and-shared-memory]` in `scripts/loop/check-guardrails.mjs` verifying `scripts/verify-muse.mjs` defines `feature.composer_focus_and_cross_thread_memory_live`, records `evidence.composerFocusAndSharedMemory`, checks composer `activeElement` focus retention and cross-thread Chinese rule memory, and captures `64-composer-focus-and-shared-memory.png`.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/*.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` all pass with 68 live checks documented accurately.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` implements Check 68 (`feature.composer_focus_and_cross_thread_memory_live`), records `evidence.composerFocusAndSharedMemory`, captures `screenshots/64-composer-focus-and-shared-memory.png`, and cleans up the temporary memory and side Thread in `finally`.
- [x] `[verify-composer-focus-and-shared-memory]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/muse-bootstrap-loop/SKILL.md` pass `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass cleanly.

## Resolution
- [2026-12-31T17:24:19.033Z] Integrated at f2da6a0 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
