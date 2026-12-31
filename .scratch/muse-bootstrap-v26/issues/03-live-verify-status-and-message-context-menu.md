# Ticket #03: Live Verification Expansion to 67 Checks (`/status` Card & Message Context Menu)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v26/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Add Check 67 (`feature.status_card_and_message_context_menu_live`) to `scripts/verify-muse.mjs`**:
   - On an isolated disposable side Thread (created and cleaned up in `finally` with bounded timeouts so Main Chat state stays spotless):
     - Execute `/clear` via the composer and verify Cloud Muse's non-clearing transcript behavior (visible `/clear` + `"对话已清除。"` bubbles stay rendered).
     - Execute `/status` via the composer and verify `[data-testid="slash-status-card"]` renders with `Model`, `Total input tokens`, `Session aggregate input tokens`, `Context used tokens`, `Context usage`, and `Usage` rows.
     - Right-click an assistant bubble to verify `[data-testid="message-more-menu"]` renders with `border-radius: 20px`, timestamp header (`message-context-timestamp`), 6 quick reaction buttons + `+` expander (`message-menu-more-reactions`), `回复`, `复制`, `共享页面`, `查看来源`, and `删除消息`; open `共享页面` (`message-share-dialog`) verifying Markdown/HTML/Link actions and close cleanly; open `查看来源` (`message-sources-dialog`) verifying empty state or sanitized sources and close cleanly.
     - Capture screenshot `screenshots/63-status-card-and-message-context-menu.png` and record `evidence.statusCardAndMessageContextMenu` in `report.json` with `pageErrors === 0 && consoleErrors === 0`.
2. **Guardrail & Bidirectional Skill Doc Synchronization**:
   - Encode `[verify-status-and-message-context-menu]` in `scripts/loop/check-guardrails.mjs` checking that `scripts/verify-muse.mjs` defines `feature.status_card_and_message_context_menu_live`, records `evidence.statusCardAndMessageContextMenu`, asserts `slash-status-card`, `message-more-menu`, `message-share-dialog`, `message-sources-dialog`, and captures `63-status-card-and-message-context-menu.png`.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/main-chat-and-drawer.md` (and `features/README.md` if applicable), and `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` all pass with 67 live checks documented accurately.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` implements Check 67 (`feature.status_card_and_message_context_menu_live`), records `evidence.statusCardAndMessageContextMenu`, captures `screenshots/63-status-card-and-message-context-menu.png`, and cleans up its temporary side Thread in `finally`.
- [x] `[verify-status-and-message-context-menu]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/muse-bootstrap-loop/SKILL.md` pass `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass cleanly.

## Resolution
- [2026-12-31T14:23:29.989Z] Integrated at 2ed0795 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
