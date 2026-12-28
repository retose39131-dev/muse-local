# Ticket #05: Live Verification Expansion to 37 Checks (MCP Secret Preservation + Approval History Filter & Run-Audit Jump)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/create-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Our live dual-process verification harness (`scripts/verify-muse.mjs`) currently proves 35 checks, but does not yet verify the two real end-to-end v14 user journeys in Chromium: preserving and explicitly clearing Vault secrets on an MCP server via Connectors, and filtering Sentinel approval history plus jumping from a historical approval directly into its Run's filtered Audit Log.

## Implementation Scope

1. **Extend `scripts/verify-muse.mjs` to 37 Live Checks**
   - **Check 36 (`feature.mcp_vault_secret_preservation`)**:
     - Navigate to Connectors (`McpConnectorPanel`) in real Chromium (with `try/finally` guaranteeing deletion of any created temporary MCP server even if an assertion fails).
     - Spin up or point to the existing local mock HTTP server in `verify-muse.mjs` (or a clean disposable HTTP URL like `http://127.0.0.1:<port>/mcp` — note `McpConnectorService` persists the server and its encrypted Vault `headerNames` even if MCP handshake returns an error, or better, serve a minimal JSON-RPC `initialize` + `tools/list` response on the harness's mock HTTP server so it even connects cleanly with 0 console/page errors!). Wait: remember `consoleErrors.length === 0`! Ensure the test MCP endpoint returns valid HTTP 200 JSON-RPC (`initialize`, `notifications/initialized`, `tools/list`) on the harness's local HTTP server so the server connects cleanly with `status: "connected"` and zero HTTP 4xx/5xx browser console errors!
     - Create a temporary remote HTTP MCP server `"Verify MCP Secrets"` with Auth header `X-Verify-Mcp-Token: mcp-secret-42`.
     - Verify `GET /api/connectors/mcp` returns `headerNames: ["X-Verify-Mcp-Token"]` and zero plaintext secret leak.
     - Click Edit on `"Verify MCP Secrets"`, verify the saved Vault header note and unchecked `mcp-clear-headers` `<Checkbox>` are visible, rename to `"Verify MCP Secrets Preserved"` leaving Auth headers blank, save, and verify `headerNames` is still `["X-Verify-Mcp-Token"]`.
     - Capture screenshot `33-mcp-secret-preservation.png`.
     - Click Edit again, check `mcp-clear-headers`, save, and verify `headerNames` is now `[]`.
     - Clean up the temporary MCP server in `finally` and verify zero temporary MCP servers remain.
     - Record structured proof in `evidence.mcpVaultSecretPreservation`.
   - **Check 37 (`feature.sentinel_approval_history_filter_and_run_jump`)**:
     - Open Settings -> Permissions (Sentinel) inside `try/finally { await closeSettingsModal().catch(() => {}); }`.
     - Verify `sentinel-approval-history` filter buttons (`approval-history-filter-all`, `approval-history-filter-approved`, `approval-history-filter-denied`, `approval-history-filter-revocable`) are visible and clicking `approval-history-filter-denied` filters to denied historical approvals (including the denied prompt-injection proxy egress approval created earlier in the run).
     - Expand the denied historical approval, click `approval-history-view-audit`, wait for `GET /api/sentinel/audit?runId=...` response and verify `audit-filter-run-id` holds that approval's `runId` and every rendered `audit-entry` matches that `runId`.
     - Capture screenshot `34-sentinel-approval-history-filter.png`.
     - Reset filters cleanly and close modal in `finally`.
     - Record structured proof in `evidence.sentinelApprovalHistoryFilterAndRunJump`.
   - Ensure `runtime.no_page_errors` still requires `pageErrors.length === 0 && consoleErrors.length === 0` across all 37 checks.
2. **Encode Permanent Guardrails (`scripts/loop/check-guardrails.mjs`)**
   - Add `[verify-mcp-secrets]` asserting `scripts/verify-muse.mjs` contains `feature.mcp_vault_secret_preservation`, `mcp-clear-headers`, and `33-mcp-secret-preservation.png`.
   - Add `[verify-approval-history-filter]` asserting `scripts/verify-muse.mjs` contains `feature.sentinel_approval_history_filter_and_run_jump`, `approval-history-filter-denied`, `approval-history-view-audit`, and `34-sentinel-approval-history-filter.png`.
3. **Refresh Current-State Verification & Loop Skill Docs**
   - Update `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/verify-muse/features/{README,main-chat-and-drawer,security-and-sentinel,visual-parity-audit}.md` in current-state language for the 37 checks and 34 screenshots (`01`–`34`).
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` Hard Guards with `[verify-mcp-secrets]`, `[verify-approval-history-filter]`, and the 37-check live suite (passing `[guard-doc-sync]` and `[docs-current-state]`).

## Acceptance Criteria

- [x] `pnpm build && pnpm run verify:muse` passes **37/37** with `pageErrors = 0`, `consoleErrors = 0`, screenshots `33-mcp-secret-preservation.png` and `34-sentinel-approval-history-filter.png`, and zero stray MCP servers left behind.
- [x] `[verify-mcp-secrets]` and `[verify-approval-history-filter]` guards are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/` docs match the 37-check harness in current-state language with zero ticket-changelog wording.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T17:37:56.144Z] Integrated at 3dd2bad via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
