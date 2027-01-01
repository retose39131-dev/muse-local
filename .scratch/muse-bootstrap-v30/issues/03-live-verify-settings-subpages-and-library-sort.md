# Ticket #03: Live Verification Expansion to 71 Checks (Settings Subpages & Library Sort/Selection Live UI)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v30/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Add Check 71 (`feature.settings_subpages_and_library_sort_live`) to `scripts/verify-muse.mjs`**:
   - Open Settings -> General (`rail-menu` -> `rail-menu-settings` -> `settings-nav-general`), exercise the reusable `SettingRow` / `SettingsSubpageHeader` drill-down navigation:
     - Click `general-owner-account-jump` verifying the Security subpage opens with visible `general-subpage-back` and passkey/security content, then click `general-subpage-back` verifying General root (`usage-summary`, `general-open-timezone`) returns cleanly;
     - Click `general-open-timezone` verifying `owner-timezone-card` renders cleanly, then click `general-subpage-back` and close Settings cleanly.
   - Navigate to the live Library view (`rail-library` -> `library-view`) and exercise the decomposed `LibraryToolbar` and `LibrarySelectionHeader`:
     - Click `library-sort` verifying `library-sort-menu` opens, select `library-sort-name-asc`; reopen `library-sort` and switch to `library-view-list`, verify list view renders cleanly, then reopen and restore `library-view-grid` and `library-sort-last-opened`;
     - Click `library-select-toggle` verifying `library-batch-bar`, `library-batch-bar-count`, `library-batch-bar-select-all`, and `library-batch-bar-close` render cleanly; capture `screenshots/67-settings-subpages-and-library-sort.png`; click `library-batch-bar-close` verifying selection mode exits cleanly and `library-select-toggle` returns.
   - In `finally` with bounded timeouts (`timeout: 5_000`), ensure any open Settings modal is dismissed and return to `baseUrl` (Main Chat); record `evidence.settingsSubpagesAndLibrarySort` in `report.json` asserting `pageErrors.length === 0 && consoleErrors.length === 0`.
2. **Guardrail & Bidirectional Skill Doc Synchronization**:
   - Encode `[verify-settings-subpages-and-library-sort]` in `scripts/loop/check-guardrails.mjs` verifying `scripts/verify-muse.mjs` Check 71 asserts `feature.settings_subpages_and_library_sort_live`, `settingsSubpagesAndLibrarySort`, `67-settings-subpages-and-library-sort.png`, `general-owner-account-jump`, `general-subpage-back`, `general-open-timezone`, `library-sort`, `library-sort-menu`, `library-sort-name-asc`, `library-view-list`, `library-view-grid`, `library-select-toggle`, `library-batch-bar`, `library-batch-bar-close`, bounded `finally` cleanup, and zero `pageErrors`/`consoleErrors`.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/*.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` all pass with **71** live checks documented accurately.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` implements Check 71 (`feature.settings_subpages_and_library_sort_live`), records `evidence.settingsSubpagesAndLibrarySort`, captures `screenshots/67-settings-subpages-and-library-sort.png`, and restores clean Main Chat state in `finally`.
- [x] `[verify-settings-subpages-and-library-sort]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/*.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` pass `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass cleanly.

## Resolution
- [2027-01-01T02:23:49.929Z] Integrated at da16a23 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
