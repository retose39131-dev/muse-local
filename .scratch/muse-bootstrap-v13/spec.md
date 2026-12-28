# Muse Local Bootstrap v13: Sentinel Audit Replay & Safe Export, Custom Provider Header Preservation & shadcn Alignment, 8-Module Deep Decomposition & 35-Check Live Proof

**Status:** resolved
**Branch:** `feat/bootstrap-v13` (branched from merged `main` at `696e995`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`696e995`) to close the Sentinel operational loop between Audit Log, Dry-Run Simulator, Policy authoring, and safe JSON/CSV audit export; eliminate the Custom Provider header-wiping bug while bringing `SentinelAuditPanel` and `ApprovalHistoryItem` into full `shadcn/ui` compliance; decompose all 8 onboarded v13 ratchet targets across Shared, Control Plane, and Web; and expand end-to-end live verification to 35 checks:

1. **Sentinel Audit Replay Prefill & Formula-Safe JSON/CSV Export (Ticket #01)**
   - Expose `GET /api/sentinel/audit/export` reusing the exact validated audit filter seam (`decision`, `source`, `reasonCode`, `target`, `runId`, `from`, `to`) plus validated `format` (`json` | `csv`), bounded export window, `Content-Disposition: attachment`, `Cache-Control: no-store`, and OWASP CSV formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`).
   - Add pure projection helpers (`auditEntryToSimulatorDraft`, `auditEntryToPolicyDraft`) and wire one-click **Simulate action** (`audit-entry-simulate`), **Create rule** (`audit-entry-create-policy`), and **Export JSON / CSV** (`audit-export-json`, `audit-export-csv`) actions across `SentinelAuditPanel`, `useSentinel`, `useSentinelSimulator`, and `SentinelView` (keeping `sentinel-view.tsx <= 166` lines and strict `[isolation]`), and encode `[sentinel-audit-export]` in `check-guardrails.mjs`.
2. **Custom Provider Vault Header Preservation & Sentinel `shadcn/ui` Cleanup (Ticket #02)**
   - Fix Custom Provider editing so leaving the Headers input blank preserves existing Vault-encrypted headers (omits `headers` from update payload instead of sending `headers: null`), typing headers replaces them, and explicitly toggling `custom-provider-clear-headers` (`<Checkbox>`) clears them; enforce non-empty `baseUrl` on edit as well. Keep `settings-view.tsx <= 203` lines.
   - Migrate remaining hand-rolled glass containers in `SentinelAuditPanel` to `<Card variant="glass" asChild>` and native `<button>` actions in `ApprovalHistoryItem` to `shadcn/ui` `<Button>` primitives.
3. **Shared & Control Plane 5-Module Deep Decomposition (Ticket #03)**
   - Decompose all 5 onboarded shared/backend v13 ratchet targets (`shared/src/sandbox-rpc.ts`, `shared/src/sentinel.ts`, `chat/run-queue-manager.ts`, `http/routes/connectors-routes.ts`, `llm/gateway.ts`) with zero breaking export removals, zero circular ESM imports, behavior-level unit tests, and tightened `ratchet-limits.json` baselines.
4. **Web 3-Module Deep Decomposition & `i18n.tsx` Catalog Extraction (Ticket #04)**
   - Decompose all 3 onboarded Web v13 ratchet targets (`hooks/use-task-detail.ts`, `hooks/use-assistant-drawer.ts`, `lib/i18n.tsx`) under strict `[isolation]`, zero-CJK `[i18n-keys]`, full `i18n-coverage.test.ts` coverage, and tightened `ratchet-limits.json` baselines.
5. **Live Verification Expansion to 35 Checks (Ticket #05)**
   - Upgrade `scripts/verify-muse.mjs` with `feature.sentinel_audit_replay_and_export` (live Audit -> Simulate prefill with zero audit mutation, Audit -> Create rule prefill, and live JSON/CSV export verification) and `feature.custom_provider_header_preservation` (real create custom provider with Vault header -> rename edit preserving `headerNames` -> explicit clear headers removing `headerNames` -> clean delete), encode `[verify-audit-replay-export]` and `[verify-provider-headers]`, and refresh `.agents/skills/verify-muse/` docs.
6. **v13 Retrospective, Strict Ratchet Lock-In & v14 Target Onboarding (Ticket #06)**
   - Audit v13 into `.scratch/muse-bootstrap-v13/retro.md`, lock exact baselines across all 70 existing files under `--strict-ratchet`, and onboard the next 8 largest unratcheted production modules (`ownerTicket: "14"`) into `scripts/loop/ratchet-limits.json`.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (Sentinel Audit Replay/Export + Custom Provider Header Preservation & Sentinel `shadcn/ui`)**: `01` -> `02`
- **Wave 2 (All 8 v13 Ratchet Targets across Shared, Control Plane & Web)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (35-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`deepseek-v4.1-flash`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
