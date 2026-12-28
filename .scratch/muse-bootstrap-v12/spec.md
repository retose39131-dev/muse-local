# Muse Local Bootstrap v12: Sentinel Policy Dry-Run Simulator, Full Bilingual Sentinel & Relative Time, 8-Module Deep Decomposition & 33-Check Live Proof

**Status:** resolved
**Branch:** `feat/bootstrap-v12` (branched from merged `main` at `623fbae`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`623fbae`) to give the Owner a zero-side-effect Sentinel Policy Dry-Run Simulator, eliminate remaining bilingual localization gaps in Sentinel audit filters, category delimiters, and approval relative timestamps, harden the autonomous loop runner, decompose all 8 onboarded v12 ratchet targets across Control Plane and Web, and expand end-to-end live verification to 33 checks:

1. **Sentinel Policy Dry-Run Simulator (Ticket #01)**
   - Expose `POST /api/sentinel/simulate` backed by a pure read-only `SentinelService.simulate()` path that evaluates any candidate `http`, `connector`, or `tool` action against live policies, browser permissions, permission presets, and optional simulated taint contexts (`none` | `sensitive_data` | `prompt_injection`) with **zero side effects** (no audit log rows, no approval records, no taint mutations).
   - Add a dedicated `useSentinelSimulator` hook and presentational `SentinelSimulatorPanel` (`shadcn/ui` primitives, strict `[isolation]`, canonical English keys) mounted in `SentinelView` while keeping `sentinel-view.tsx <= 166` lines, and encode `[sentinel-simulator]` in `check-guardrails.mjs`.
2. **Full Bilingual Sentinel Reasons, Relative Timestamps & Loop Runner Hygiene (Ticket #02)**
   - Localize category delimiters in `sentinel-reason.ts` (`"、"` for `zh-CN`, `", "` for `en`) and provide human-readable bilingual reason labels (`sentinelReasonLabel`) for Sentinel's audit reason `<Select>` instead of raw `snake_case` codes.
   - Make relative timestamps (`formatRelativeTime` / `formatRelativeZh`) bilingual across Approval history, Command Palette, Sentinel audit timestamps, and Goals check-ins so `en` locale leaks zero Chinese time strings or delimiters.
   - Fix two mechanical bugs in `scripts/loop/bootstrap-loop.sh`: ensure `cd "$REPO_ROOT"` before committing `ready-for-human` escalations and deduplicate `Skills:` entries on merge commits.
3. **Control Plane 4-Module Deep Decomposition (Ticket #03)**
   - Decompose all 4 onboarded backend v12 ratchet targets (`chat/approval-coordinator.ts`, `chat/tool-call-coordinator.ts`, `sentinel/security-settings-service.ts`, `sentinel/certificate-authority.ts`) with zero breaking export removals, zero circular ESM imports, behavior-level unit tests, and tightened `ratchet-limits.json` baselines.
4. **Web 4-Module Deep Decomposition & `shadcn/ui` Alignment (Ticket #04)**
   - Decompose all 4 onboarded Web v12 ratchet targets (`hooks/use-model-providers.ts`, `components/settings/permissions/permissions-detail-pages.tsx`, `components/views/goals-view.tsx`, `hooks/use-routines.ts`) under strict `[isolation]`, `shadcn/ui` composition, zero-CJK `[i18n-keys]`, and tightened `ratchet-limits.json` baselines (preserving the 7 Goal categories per `TODO.md` F4).
5. **Live Verification Expansion to 33 Checks (Ticket #05)**
   - Upgrade `scripts/verify-muse.mjs` with `feature.sentinel_policy_simulator` (live allow vs prompt-injection-tainted ask simulation proving zero audit-log mutation) and `feature.bilingual_audit_and_relative_time` (real `en` locale switch proving readable reason filter labels, comma-joined English category delimiters with zero `"、"` leak, and English approval relative timestamps before restoring `zh-CN`), encode `[verify-sentinel-simulator]` and `[verify-bilingual-audit]`, and refresh `.agents/skills/verify-muse/` docs.
6. **v12 Retrospective, Strict Ratchet Lock-In & v13 Target Onboarding (Ticket #06)**
   - Audit v12 into `.scratch/muse-bootstrap-v12/retro.md`, lock exact baselines across all 62 existing files under `--strict-ratchet`, and onboard the next 8 largest unratcheted production modules (`ownerTicket: "13"`) into `scripts/loop/ratchet-limits.json`.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Sentinel Dry-Run Simulator + Bilingual Sentinel/Time & Loop Hygiene)**: `01` -> `02`
- **Wave 2 (All 8 v12 Ratchet Targets across Control Plane & Web)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (33-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`deepseek-v4.1-flash`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
