# Muse Local Bootstrap v14: MCP Vault Secret Preservation, Sentinel Approval History Filtering & Run-Audit Jump, 8-Module Deep Decomposition & 37-Check Live Proof

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v14` (branched from merged `main` at `2b24b1b`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`2b24b1b`) to close the MCP Connector Vault secret-management gap, upgrade Sentinel approval history operations with instant Run-correlated audit filtering, clean up remaining `shadcn/ui` primitives across MCP / Sentinel / System Files, decompose all 8 onboarded v14 ratchet targets across Control Plane and Web, and expand end-to-end live verification to 37 checks:

1. **MCP Server Vault Secret Preservation, Strict Draft Validation & `shadcn/ui` Alignment (Ticket #01)**
   - Extend `mcpServerUpdateRequestSchema` (`packages/shared/src/mcp.ts`) and `McpConnectorService.updateServer()` (`packages/control-plane/src/connectors/mcp/service.ts`) to support explicit tri-state secret semantics (`undefined` preserves existing Vault headers/env, `null` explicitly clears them, non-empty record replaces them).
   - Extract `packages/web/src/lib/mcp-connector-draft.ts` strictly rejecting malformed header lines (missing `:`, empty key), malformed env lines (missing `=`, empty key), and empty JSON objects `{}` so typos on edit can never silently wipe Vault secrets.
   - Surface saved Vault `headerNames` / `envNames` notices and explicit `mcp-clear-headers` / `mcp-clear-env` `<Checkbox>` controls (`<Field orientation="horizontal" disabled={...}>`) in `McpServerForm`, migrate `McpServerForm` to `<Card variant="glass" asChild>` with `<Spinner data-icon="inline-start" />` + `aria-busy`, keep `mcp-connector-panel.tsx <= 151` lines and `use-mcp-connectors.ts <= 444` lines, and encode `[mcp-secret-preservation]` in `scripts/loop/check-guardrails.mjs`.
2. **Sentinel Approval History Filtering, Run-Audit Jump & `shadcn/ui` Cleanup (Ticket #02)**
   - Add pure approval-history filtering helpers (`APPROVAL_HISTORY_TABS`, `filterApprovalHistory`, `countApprovalHistory`) in `sentinel-view-model.ts` and render filter controls (`approval-history-filter-all`, `approval-history-filter-approved`, `approval-history-filter-denied`, `approval-history-filter-revocable`) in `SentinelApprovalsPanel` wrapped in `<Card variant="glass">`.
   - Add a one-click **View Run audit** action (`approval-history-view-audit`) on `ApprovalHistoryItem` (when `approval.runId` is present) that sets Sentinel Audit filters to that `runId`, executes the filtered audit query, and scrolls to the audit panel, while keeping `sentinel-view.tsx <= 162` lines and `use-sentinel.ts <= 502` lines.
   - Migrate remaining hand-rolled binary-preview header controls in `SystemFilesWorkspace` (`system-file-binary-back`, `system-file-binary-download`) to `shadcn/ui` `<Button>` primitives and add `aria-busy` + `<Spinner data-icon="inline-start" />` to its create/delete dialogs while staying `<= 447` lines.
3. **Control Plane 5-Module Deep Decomposition (Ticket #03)**
   - Decompose all 5 onboarded backend v14 ratchet targets (`chat/presentation.ts`, `artifacts/service.ts`, `artifacts/builtin-tools.ts`, `chat/takeover-controller.ts`, `memory/memory-distiller.ts`) with zero breaking export removals, zero circular ESM imports, behavior-level unit tests, and tightened `ratchet-limits.json` baselines.
4. **Web 3-Module Deep Decomposition & Lifecycle Hygiene (Ticket #04)**
   - Decompose all 3 onboarded Web v14 ratchet targets (`hooks/use-sentinel.ts`, `components/views/system-files-workspace.tsx`, `hooks/use-mcp-connectors.ts`) under strict `[isolation]`, zero-CJK `[i18n-keys]`, `mountedRef` unmount/race guards, unit/browser tests, and tightened `ratchet-limits.json` baselines.
5. **Live Verification Expansion to 37 Checks (Ticket #05)**
   - Upgrade `scripts/verify-muse.mjs` with `feature.mcp_vault_secret_preservation` (real Connectors create remote HTTP MCP server with Vault header -> rename edit preserving `headerNames` -> explicit `mcp-clear-headers` clearing to `headerNames: []` -> clean delete, screenshot `33-mcp-secret-preservation.png`) and `feature.sentinel_approval_history_filter_and_run_jump` (real Sentinel approval history filter toggling + clicking `approval-history-view-audit` to filter audit stream by `runId`, screenshot `34-sentinel-approval-history-filter.png`), encode `[verify-mcp-secrets]` and `[verify-approval-history-filter]`, and refresh `.agents/skills/verify-muse/` docs.
6. **v14 Retrospective, Strict Ratchet Lock-In & v15 Target Onboarding (Ticket #06)**
   - Audit v14 into `.scratch/muse-bootstrap-v14/retro.md`, lock exact baselines across all 78 existing files under `--strict-ratchet`, and onboard the next 8 largest unratcheted production modules (`ownerTicket: "15"`) into `scripts/loop/ratchet-limits.json`.

## 2. Wave Plan & Dependency Graph

- **Wave 1 (MCP Vault Secret Preservation + Sentinel Approval History Filtering & `shadcn/ui`)**: `01` -> `02`
- **Wave 2 (All 8 v14 Ratchet Targets across Control Plane & Web)**: `03` (blocked by `02`) -> `04` (blocked by `03`)
- **Wave 3 (37-Check Live Proof + Retro Self-Bootstrap)**: `05` (blocked by `01, 02, 03, 04`) -> `06` (blocked by `05`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md` (use `Policy`/`策略`, never `Rule`/`规则`), `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every wave clears remote Brake 1 + Brake 2 (`deepseek-v4.1-flash`, `max`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
