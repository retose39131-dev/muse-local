# Ticket #04: v26 Retrospective, `[message-context-and-status-hygiene]` Guardrail, Strict Ratchet Lock-In (182 Controlled Files) & v27 Target Onboarding

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v26/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Retrospective Audit (`.scratch/muse-bootstrap-v26/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v26/decisions.tsv`, Brake 1 gate logs, Brake 2 dual-axis review reports, commits from `09ad466` through Ticket #03, and the fresh 67/67 `verify:muse` run.
   - Record findings by severity, structural lessons encoded, and audit trail checks using portable repo-relative paths only.
2. **Encode Structural Guardrail `[message-context-and-status-hygiene]`**:
   - Add `[message-context-and-status-hygiene]` in `scripts/loop/check-guardrails.mjs` enforcing:
     - `packages/web/src/components/common/message-context-menu.tsx` uses `@radix-ui/react-dropdown-menu`, composes `IconButton`, and uses valid `rounded-[20px]` (not undefined `rounded-20`);
     - `packages/web/src/components/rich-cards.tsx` gates `parseSlashStatusMessage()` behind `allowStatusCard` (defaulting `false`);
     - `packages/web/src/lib/message-sources.ts` imports URL sanitization from `./markdown-url` and never imports from `../components/`;
     - `packages/web/src/lib/dom-selection.ts` checks both `anchor` and `focus` containment inside `container` (`container.contains(anchor) && container.contains(focus)`).
   - Document `[message-context-and-status-hygiene]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` and cross-reference in `.agents/skills/verify-muse/SKILL.md`.
3. **Strict Ratchet Lock-In (182 Controlled Files) & v27 Target Onboarding**:
   - Lock exact `countLines()` ceilings for all 174 existing controlled files in `scripts/loop/ratchet-limits.json`.
   - Select the next **8** largest unratcheted production code modules under `packages/` (excluding the 4 intentional catalog/schema/E2E files: `i18n-zh-extra.ts`, `e2e-control-plane.ts`, `db/schema.ts`, `i18n-zh-base.ts`, with deterministic ascending-path tie-breaking) — which brings the M1/M2 giant Control Plane modules (`space-db.ts`, `event-hooks/runner.ts`, `space-action-runner.ts`, `space-runtime.ts`, `event-hooks/service.ts`, `agent/muse-db-tool.ts`, `chat/background-subagent-store.ts`, `data-controls/forget-service.ts`) under ratchet control with `ownerTicket: "27"` (`182` controlled files total!).
   - Verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
4. **Skill Doc Sync & Fresh 67/67 Proof**:
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with completed v26 targets (exact line counts), 182 controlled files, onboarded v27 targets, and `[message-context-and-status-hygiene]`.
   - Verify `pnpm build && pnpm typecheck && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v26 --base main` and log the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v26/retro.md` exists with concrete severity-ordered findings, encoded lessons, and portable repo-relative paths.
- [x] `[message-context-and-status-hygiene]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `scripts/loop/ratchet-limits.json` locks exact ceilings across all **182** controlled files (174 existing + 8 v27 targets) and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
- [x] Fresh 67/67 `verify:muse` passes with `pageErrors = 0`, `consoleErrors = 0`, and full `check:traceability` passes.

## Resolution
- [2026-12-31T15:11:35.054Z] Integrated at 80d471b via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
