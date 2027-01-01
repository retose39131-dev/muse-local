# Muse Local Bootstrap v30: 8-Module Deep Decomposition (Space DB Worker/Pool, Proxy Approval, Deep Research, Usage Window, Library Toolbar, Setting Row & Command Palette), 71-Check Live Proof & `[web-ui-primitives-no-business-coupling]` AST Guardrail

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v30` (branched from merged `main` at `c524c64`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`c524c64`) as Loop 5 (finale) of the 5-loop consolidation campaign (`v26 -> v30`) to deeply decompose all 8 onboarded v30 ratchet targets (`382–412` lines each across Control Plane and Web), deduplicate shared Space DB SQLite utilities, strengthen reusable `shadcn/ui` & common UI composition with strict UI/business decoupling, expand real-browser live verification to **71 checks**, encode the repo-wide AST guardrail `[web-ui-primitives-no-business-coupling]`, lock exact strict ratchets across **214 controlled files**, and onboard the next 8 targets for `v31`:

1. **Control Plane Five-Module Deep Decomposition (Ticket #01)**
   - Deeply decompose `packages/control-plane/src/artifacts/space-db-worker.ts` (`412 -> <= 200`), `packages/control-plane/src/artifacts/space-db-pool.ts` (`382 -> <= 230`, deduplicating shared SQLite handle/WAL/size utilities), `packages/control-plane/src/sentinel/proxy-approval.ts` (`412 -> <= 250`), `packages/control-plane/src/browser/deep-research-runner.ts` (`395 -> <= 240`), and `packages/control-plane/src/usage/usage-window.ts` (`389 -> <= 200`).
   - Preserve 100% of public exports, zero circular ESM imports (`[esm-no-cycles]`), zero security regressions, zero-`as` TDD seam tests (`packages/control-plane/test/ticket01-v30-control-plane-decomposition.test.ts`), and tightened `ratchet-limits.json` baselines.
2. **Web Three-Module Component Reuse & Decoupling Decomposition (Ticket #02)**
   - Deeply decompose `packages/web/src/components/library/library-toolbar.tsx` (`404 -> <= 220`, extracting pure sorting/catalog metadata into `packages/web/src/lib/library-sort.ts` and reusable `LibrarySelectionHeader` into `packages/web/src/components/library/library-selection-header.tsx`), `packages/web/src/components/common/setting-row.tsx` (`385 -> <= 220`, extracting `SettingsSelectRow`, `SettingsToggleRow`, and `SettingsSubpageHeader` into `packages/web/src/components/common/settings-controls.tsx`), and `packages/web/src/lib/command-palette-builders.ts` (`404 -> <= 220`, extracting pure ranking/thread builders into `packages/web/src/lib/command-palette-ranking.ts`).
   - Preserve 100% of public exports, strict `shadcn/ui` composition, `[isolation]`, and `[web-lib-never-imports-components]`, add zero-`as` unit + `@vitest/browser-playwright` tests, and tighten `ratchet-limits.json` baselines.
3. **Live Verification Expansion to 71 Checks (Settings Subpages & Library Sort/Selection Live UI) (Ticket #03)**
   - Expand `scripts/verify-muse.mjs` with Check 71 (`feature.settings_subpages_and_library_sort_live`, screenshot `67-settings-subpages-and-library-sort.png`) proving live Settings -> General drill-down subpages (`SettingRow` / `SettingsSubpageHeader` back navigation across Security & Timezone) and Library toolbar sort/view-mode/selection-header controls (`library-sort`, `library-sort-menu`, `library-view-list`/`grid`, `library-select-toggle`, `library-batch-bar`) with bounded `finally` cleanup and `pageErrors = 0, consoleErrors = 0`.
   - Encode `[verify-settings-subpages-and-library-sort]` in `scripts/loop/check-guardrails.mjs` and synchronize `.agents/skills/verify-muse/**/*.md` & `.agents/skills/muse-bootstrap-loop/SKILL.md` under `[verify-doc-sync]` and `[guard-doc-sync]`.
4. **v30 Retrospective, `[web-ui-primitives-no-business-coupling]` AST Guardrail, Strict Ratchet Lock-In (214 Controlled Files) & v31 Target Onboarding (Ticket #04)**
   - Audit `muse-bootstrap-v30` (and summarize the `v26 -> v30` 5-loop consolidation) into `.scratch/muse-bootstrap-v30/retro.md` (portable repo-relative paths only).
   - Encode repo-wide TypeScript AST guardrail `[web-ui-primitives-no-business-coupling]` in `scripts/loop/check-guardrails.mjs` scanning every non-test `.ts`/`.tsx` module under `packages/web/src/components/ui/` (fail-closed if `< 30` files discovered) plus reusable settings primitives `packages/web/src/components/common/setting-row.tsx` and `packages/web/src/components/common/settings-controls.tsx` to reject runtime imports/re-exports/dynamic imports targeting `packages/web/src/hooks/`, `packages/web/src/lib/api`, `packages/web/src/components/views/`, or `packages/web/src/components/settings/`, backed by >= 10 built-in in-memory valid/violation self-test fixtures.
   - Lock exact `--strict-ratchet` ceilings across all 206 existing controlled files and onboard the next 8 largest unratcheted production code modules (`ownerTicket: "31"`) for **214 controlled files total**, refresh skill docs, and record fresh 71/71 proof.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (All 8 v30 Ratchet Targets Deeply Decomposed across Control Plane & Web)**: `01` -> `02`
- **Wave 2 (71-Check Live Proof + v30 Retro & UI-Primitive Isolation AST Guardrail Bootstrap)**: `03` (blocked by `02`) -> `04` (blocked by `03`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every ticket clears remote Brake 1 + Brake 2 (`opencode-go/deepseek-v4.1-flash`, `xhigh` via Rex on `192.168.101.225`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
