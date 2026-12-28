# Muse Local Bootstrap v11: Sentinel Security Audit Filtering & Posture Summary, Zero CJK i18n Keys, 8-Module Deep Decomposition & 31-Check Live Proof

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v11` (branched from merged `main` at `286ab9b`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`286ab9b`) to elevate Sentinel security observability, permanently eliminate English-locale Chinese key leakage across the entire Web UI, decompose all 8 onboarded v11 ratchet targets plus duplicated Run enqueueing logic, and expand end-to-end live verification to 31 checks:

1. **Sentinel Security Audit Filtering, SQL Posture Summary & Source Badges (Ticket #01)**
   - Extend `GET /api/sentinel/audit` and `AuditService.list()` with validated `source` (`rule` | `default` | `security`) and `reasonCode` filters, replace full-table `.all().length` counting with SQL `count(*)` aggregation, and return an `AuditLogSummaryDto` (`total`, `allow`, `ask`, `deny`, `security`, `promptInjection`).
   - Add a presentational Sentinel posture summary bar (`sentinel-audit-summary`) with one-click Security filter toggle (`audit-summary-security`), `Source` and `Reason` filter controls, and semantic `<Badge>` security-source markers inside `SentinelAuditPanel` while preserving strict `[isolation]` and `sentinel-view.tsx <= 187`.
2. **Zero CJK Translation Keys Across Web UI & Strict `[i18n-keys]` Lock-In (Ticket #02)**
   - Normalize all 65 remaining Chinese-literal `t()`/`tr()` keys across the 15 legacy allowlisted Web files into canonical English keys with faithful `GLOSSARY.md`-aligned Simplified Chinese translations in `i18n-zh-extra.ts`.
   - Remove the 15-file legacy allowlist from `[i18n-keys]` in `scripts/loop/check-guardrails.mjs` so zero Chinese translation keys are permitted anywhere in `packages/web/src`.
3. **Control Plane 3-Engine Deep Decomposition & `run-queue-manager.ts` Enqueue Deduplication (Ticket #03)**
   - Decompose all 3 onboarded backend v11 ratchet targets (`connectors/google-oauth.ts`, `notifications/store.ts`, `chat/tool-execution.ts`) with zero breaking export removals, zero circular ESM imports, and intact single-flight OAuth refresh & prompt-injection guard boundaries.
   - Deduplicate the three parallel Run-enqueueing paths in `chat/run-queue-manager.ts` (`sendOwnerMessage`, `startRoutineRun`, `startHeartbeatRun`) behind a shared internal enqueue helper.
4. **Web 5-Module Deep Decomposition, `shadcn/ui` Alignment & Document Word Stats / Active Outline (Ticket #04)**
   - Decompose all 5 onboarded Web v11 ratchet targets (`notification-settings-panel.tsx`, `memory-view.tsx`, `usage-view.tsx`, `use-notifications.ts`, `document-editor.tsx`) under strict `[isolation]` and `shadcn/ui` composition rules (replacing raw status spans, hand-rolled `<button>` toggles, custom search wrappers, and `<Spinner size=...>` overrides).
   - Add deterministic document word/reading-time stats (`document-word-stats`) and active outline heading highlighting (`activeHeadingId`) to `DocumentEditor`.
5. **Live Verification Expansion to 31 Checks (Ticket #05)**
   - Upgrade `scripts/verify-muse.mjs` with `feature.sentinel_security_audit_filter` (live Sentinel posture summary + `source=security` & `reasonCode=prompt_injection_detected` filtering) and `feature.english_locale_zero_cjk_leak` (real `en` locale switch verifying English UI parity + `document-word-stats` + zero leaked CJK UI keys, then restoring `zh-CN`), encode `[verify-sentinel-filter]` and `[verify-en-locale]`, and refresh `.agents/skills/verify-muse/` docs.
6. **v11 Retrospective, Strict Ratchet Lock-In & v12 Target Onboarding (Ticket #06)**
   - Audit v11 into `.scratch/muse-bootstrap-v11/retro.md`, lock exact baselines under `--strict-ratchet`, and onboard the next 8 production modules (`ownerTicket: "12"`) into `scripts/loop/ratchet-limits.json`.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Sentinel Security Audit Observability + Zero-CJK i18n Cleanup)**: `01` -> `02`
- **Wave 2 (All 8 v11 Ratchet Targets + Run Queue Deduplication & Document Stats)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (31-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`deepseek-v4.1-flash`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
