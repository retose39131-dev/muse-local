# Ticket #04: Web Three-Module Deep Decomposition & Lifecycle Hygiene (v14 Ratchet Targets)

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Three Web modules onboarded as v14 ratchet targets (`hooks/use-sentinel.ts` 502, `components/views/system-files-workspace.tsx` 447, `hooks/use-mcp-connectors.ts` 444) each combine multiple independent concerns (policies + approvals + audit inside one hook; binary preview + create/delete modals + context menu + document editing inside one view; form state + CRUD mutations + notice formatting inside one MCP hook). Decomposing them into focused deep modules strengthens UI/business isolation, eliminates unmount/concurrency leaks, and lowers reader load.

## Implementation Scope

1. **`packages/web/src/hooks/use-sentinel.ts` (`502 -> <= 300` lines)**
   - Extract cohesive sub-hooks or pure helpers:
     - `packages/web/src/hooks/use-sentinel-policies.ts` owning Policy form state (`PolicyFormState`, `EMPTY_POLICY_FORM`, `policyToForm`), `policies`, `editingId`, `busy`, `loadPolicies`, `resetForm`, `handleSubmit`, `handleDelete`, `handleMove`, `handleToggleEnabled` (with full `mountedRef` guards).
     - `packages/web/src/hooks/use-sentinel-audit.ts` owning `EMPTY_AUDIT_FILTERS`, `audit`, `filters`, `appliedFilters`, `exportingFormat`, `loadAudit`, `handleApplyFilters`, `handleQuickFilterSource`, `handleFilterAuditByRun`, `handleResetFilters`, `handleExportAudit` (preserving `auditRequestSeqRef`, `exportingRef`, `mountedRef`, and updating `appliedFilters` only on `loadAudit` success).
   - Keep `useSentinel()` in `use-sentinel.ts` as the clean orchestrating hook re-exporting `PolicyFormState`, `EMPTY_POLICY_FORM`, `policyToForm` and preserving its exact return shape and behavior (including approvals + realtime sync + `mountedRef`).
2. **`packages/web/src/components/views/system-files-workspace.tsx` (`447 -> <= 260` lines)**
   - Extract purely presentational components under `packages/web/src/components/system-files/` (strictly zero `api.*`/`fetch` calls, canonical English i18n keys only, `shadcn/ui` `<Button>`/`<ModalDialog>`/`<AlertBanner>`/`<Spinner>`):
     - `system-file-binary-preview.tsx` owning the binary/image preview header and viewport (`system-file-binary`, `system-file-binary-back`, `system-file-binary-download`, `system-file-image`).
     - `system-file-dialogs.tsx` owning `SystemFileCreateDialog` (`system-file-create-dialog`) and `SystemFileDeleteDialog` (`system-file-delete-dialog`) plus `DeleteTarget` type and `buildSystemFileMenuItems()` pure helper.
   - Keep `SystemFilesWorkspace` focused on coordinating `useSystemFiles` + `useDockedDiscussion` + `useContextMenu` cleanly under `<= 260` lines.
3. **`packages/web/src/hooks/use-mcp-connectors.ts` (`444 -> <= 290` lines)**
   - Extract pure notice/state helpers (`packages/web/src/lib/mcp-connector-status.ts` or keep inside `lib/mcp-connector-draft.ts`) for formatting localized MCP connection/refresh/policy/test notices and upserting server lists cleanly.
   - Add `mountedRef` unmount protection and sequence guard on `load()` plus `mountedRef` checks across every async mutation (`handleCreate`, `handleUpdate`, `handleTest`, `handleToggle`, `handleRefresh`, `handleDelete`, `handlePolicyChange`) so unmounting Connectors never triggers state updates on unmounted components.
   - Preserve all existing exports (`useMcpConnectors`, `parseHeadersInput`, `parseEnvInput`, `parseArgsInput`, `mcpEffectLabel`) and exact controller return shape.
4. **Ratchet & Guardrail Alignment (`scripts/loop/ratchet-limits.json`)**
   - Tighten `maxLines` in `scripts/loop/ratchet-limits.json` for `use-sentinel.ts`, `system-files-workspace.tsx`, and `use-mcp-connectors.ts` to their exact post-split `countLines()` values (`<= 300 / <= 260 / <= 290`).
5. **Behavior Tests (TDD)**
   - Add `packages/web/test/ticket04-v14-web-modules.test.ts` testing extracted pure helpers (menu builders, MCP notice/upsert helpers, policy/audit helpers).
   - Add `packages/web/test/ticket04-v14-web-modules.browser.test.tsx` (`@vitest/browser-playwright`) testing `SystemFileBinaryPreview`, `SystemFileCreateDialog` / `SystemFileDeleteDialog`, and `useSentinel` / `useMcpConnectors` lifecycle/unmount safety.

## Acceptance Criteria

- [x] All 3 Web v14 targets drop below their line ceilings (`use-sentinel.ts <= 300`, `system-files-workspace.tsx <= 260`, `use-mcp-connectors.ts <= 290`) while preserving public exports and strict `[isolation]` / `[i18n-keys]` / `shadcn/ui` compliance.
- [x] `useMcpConnectors` and extracted Sentinel sub-hooks guard all async paths against unmount and stale responses.
- [x] `scripts/loop/ratchet-limits.json` `maxLines` are tightened for all 3 files.
- [x] All new unit/browser tests and Brake 1 gates pass.

## Resolution
- [2026-12-28T17:05:00.048Z] Integrated at affc8ff via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
