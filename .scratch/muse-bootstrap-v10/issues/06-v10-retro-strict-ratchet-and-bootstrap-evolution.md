# Ticket #06: v10 Retrospective, Strict Ratchet Lock-In & v11 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Every bootstrap wave finishes with a structural retrospective (`.agents/skills/retro/SKILL.md`) that turns concrete lessons from T01–T05 into permanent mechanical guardrails, tightens all file-size ratchets under `--strict-ratchet`, refreshes current-state skill docs, and onboards the next batch of large modules so v11 starts strictly stronger.

## Implementation Scope

1. **Audit v10 Execution & Write `.scratch/muse-bootstrap-v10/retro.md`**
   - Inspect `.scratch/muse-bootstrap-v10/decisions.tsv`, Brake 1 gate logs, Brake 2 review outputs, commits across T01–T05, and a fresh live `pnpm build && pnpm run verify:muse` report.
   - Document findings by severity (root cause, concrete evidence paths/commits, disposition), lessons encoded in structure, and an audit trail check.
   - Include valid `.agents/skills/...` citations in `retro.md`.
2. **Tighten Exact Ratchets & Onboard Next v11 Targets (`scripts/loop/ratchet-limits.json`)**
   - Set every existing entry's `maxLines` (and updated `targetLines` for completed v10 targets) in `scripts/loop/ratchet-limits.json` to its exact current `countLines()` value so `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with **zero violations and zero shrink notices**.
   - Onboard the next 8 largest unratcheted production source modules (`ownerTicket: "11"`) with exact current `maxLines` and realistic `targetLines`:
     - `packages/control-plane/src/connectors/google-oauth.ts`
     - `packages/web/src/components/views/notification-settings-panel.tsx`
     - `packages/web/src/components/views/memory-view.tsx`
     - `packages/control-plane/src/notifications/store.ts`
     - `packages/control-plane/src/chat/tool-execution.ts`
     - `packages/web/src/components/views/usage-view.tsx`
     - `packages/web/src/components/common/document-editor.tsx`
     - `packages/web/src/hooks/use-notifications.ts`
3. **Verify & Refresh Structural Guardrails & Skill Docs**
   - Encode any mechanical lesson discovered across T01–T05 in `scripts/loop/check-guardrails.mjs` (or `verify-traceability.mjs`).
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` in current-state language to reflect all v10 hard guards (`[brand-consistency]`, `[verify-proxy-injection]`, `[verify-document-outline]`), the 29-check live suite, and the onboarded v11 ratchet targets (must pass `[docs-current-state]` and `[guard-doc-sync]`).
4. **Fresh Proof & Decision Log**
   - Run `pnpm build && pnpm run verify:muse` (confirm 29/29 pass, `pageErrors = 0`, `consoleErrors = 0`) and append a retro decision row via `scripts/loop/log-decision.sh` citing `.agents/skills/retro/SKILL.md`, `.agents/skills/verify-muse/SKILL.md`, and the exact `.cache/verify-muse/<runId>/report.json` path.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v10/retro.md` exists, cites real `.agents/skills/...` paths, and summarizes T01–T05 findings, encoded lessons, and audit trail checks.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with zero violations and zero shrink notices across all controlled files including the 8 newly onboarded v11 targets.
- [x] `.agents/skills/muse-bootstrap-loop/SKILL.md` accurately describes current state and passes `[docs-current-state]` and `[guard-doc-sync]`.
- [x] Fresh `pnpm run verify:muse` passes 29/29 with zero console/page errors and is recorded in `.scratch/muse-bootstrap-v10/decisions.tsv`.
- [x] `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `node scripts/loop/check-guardrails.mjs --strict-ratchet`, and `pnpm run check:traceability -- --feature muse-bootstrap-v10 --base <base>` all pass.

## Resolution
- [2026-12-28T00:51:37.210Z] Integrated at c5301c8 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
