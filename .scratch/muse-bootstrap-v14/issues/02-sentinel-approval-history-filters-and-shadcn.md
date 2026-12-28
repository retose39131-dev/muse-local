# Ticket #02: Sentinel Approval History Filtering, Run-Audit Jump & shadcn/ui Cleanup

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`SentinelApprovalsPanel` currently dumps all historical approvals in a single flat hand-rolled `<div>` with no way to filter by outcome (Approved, Denied/Other, or Revocable persistent Policies) and no shortcut to inspect the corresponding Run's Sentinel Audit Log entries. Meanwhile, `SystemFilesWorkspace` still renders a raw `<button>` and a hand-styled `<a>` link in its binary file preview header instead of `shadcn/ui` `<Button>` primitives, and lacks `aria-busy` / `<Spinner>` feedback on its create/delete modal actions.

## Implementation Scope

1. **Pure Approval History Filtering Helpers (`packages/web/src/components/sentinel/sentinel-view-model.ts`)**
   - Export `APPROVAL_HISTORY_FILTER_TABS = ["all", "approved", "denied", "revocable"] as const` and `ApprovalHistoryFilterTab`.
   - Export `isRevocableApproval(approval: ApprovalDto): boolean` returning true iff `(approval.decisionKind === "approved_always" || approval.decisionKind === "approved_site") && Boolean(approval.policyId) && !approval.policyRevoked`.
   - Export `filterApprovalHistory(approvals: readonly ApprovalDto[], tab: ApprovalHistoryFilterTab): ApprovalDto[]`:
     - `"all"`: all approvals
     - `"approved"`: `approval.status === "approved" || approval.status === "edited"`
     - `"denied"`: `approval.status === "denied" || approval.status === "expired" || approval.status === "cancelled"`
     - `"revocable"`: `isRevocableApproval(approval)`
   - Export `countApprovalHistory(approvals: readonly ApprovalDto[]): Record<ApprovalHistoryFilterTab, number>`.
2. **Sentinel Approval History Filters, `<Card>` Migration & Run-Audit Jump (`packages/web/src/components/common/approval-history-item.tsx`, `packages/web/src/components/sentinel/sentinel-approvals-panel.tsx`, `packages/web/src/hooks/use-sentinel.ts`, `packages/web/src/components/views/sentinel-view.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`)**
   - Update `ApprovalHistoryItem`:
     - Accept optional `onViewAuditRun?: (runId: string) => void`.
     - Reuse `isRevocableApproval` (or keep identical logic) and when `approval.runId && onViewAuditRun`, render a compact `<Button type="button" variant="ghost" size="sm" data-testid="approval-history-view-audit">` labeled `{t("View Run audit")}` inside the expanded action bar (stopping event propagation and calling `onViewAuditRun(approval.runId)`).
   - Update `SentinelApprovalsPanel` (strictly presentational, zero `api.*`/`fetch` calls, canonical English i18n keys only, never use forbidden term `Rule`):
     - Accept optional `onViewAuditRun?: (runId: string) => void`.
     - Render filter `<Button type="button" size="sm">` buttons in the Approval history header with `data-testid="approval-history-filter-all"`, `approval-history-filter-approved`, `approval-history-filter-denied`, `approval-history-filter-revocable`, `aria-pressed={active}`, showing localized label + count (`{t("All")} {counts.all}`, `{t("Approved")} {counts.approved}`, `{t("Denied & expired")} {counts.denied}`, `{t("Revocable")} {counts.revocable}`).
     - Replace the hand-rolled `<div className="mt-3 flex flex-col gap-1 rounded-2xl border border-fill-divider bg-fill-primary p-3 shadow-sm backdrop-blur">` list wrapper with `<Card variant="glass" className="mt-3 flex flex-col gap-1 p-3 shadow-sm">`.
     - Show a localized `<EmptyState testId="sentinel-approval-history-filtered-empty">` when `approvalHistory.length > 0` but the selected filter matches zero items.
   - Update `useSentinel()` (`packages/web/src/hooks/use-sentinel.ts`, MUST stay `<= 502` lines):
     - Export `handleFilterAuditByRun(runId: string)` which sets `filters` to `{ ...EMPTY_AUDIT_FILTERS, runId }` and calls `void loadAudit(nextFilters)` (updating `appliedFilters` only when `loadAudit` succeeds).
   - Update `SentinelView` (`packages/web/src/components/views/sentinel-view.tsx`, MUST stay `<= 162` lines!):
     - Attach `auditSectionRef` around the audit panel and pass `onViewAuditRun` to `SentinelApprovalsPanel` calling `sentinel.handleFilterAuditByRun(runId)` and scrolling `auditSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" })`. Keep total file lines `<= 162`!
   - Add all new canonical English keys to `packages/web/src/lib/i18n-zh-extra.ts` (avoid duplicating keys already in `i18n-zh-base.ts`).
3. **`SystemFilesWorkspace` `shadcn/ui` Primitive Cleanup (`packages/web/src/components/views/system-files-workspace.tsx`)**
   - MUST stay `<= 447` lines (strict ratchet ceiling!).
   - Replace the raw `<button data-testid="system-file-binary-back">` with `<Button type="button" variant="ghost" size="icon-sm" data-testid="system-file-binary-back" aria-label={t("Back to system files")} title={t("Back to system files")} onClick={files.closeDocument}><ArrowLeft /></Button>`.
   - Replace the hand-styled `<a data-testid="system-file-binary-download">` with `<Button variant="outline" size="sm" asChild><a data-testid="system-file-binary-download" href={sandboxFileRawUrl(document.path, true)} download={document.name}><Download data-icon="inline-start" />{t("Download")}</a></Button>`.
   - Add `aria-busy={createBusy}` / `aria-busy={deleteBusy}` and `<Spinner data-icon="inline-start" />` (replacing the static icon while busy) on `system-file-create-submit` and `system-file-delete-confirm`.
4. **Tests (TDD Red -> Green)**
   - Add `packages/web/test/ticket02-v14-approval-history-and-shadcn.browser.test.tsx` (`@vitest/browser-playwright`) testing:
     - `filterApprovalHistory` / `countApprovalHistory` across `all`, `approved`, `denied`, `revocable` (excluding already-revoked policies);
     - `SentinelApprovalsPanel` filter toggles, filtered empty state, `<Card>` glass styling, and `approval-history-view-audit` callback wiring;
     - Full `SentinelView` integration: expanding an approval with `runId` and clicking `approval-history-view-audit` populates `audit-filter-run-id` and triggers `GET /api/sentinel/audit?runId=...` in both `en` and `zh-CN` (zero CJK leak in `en`);
     - `SystemFilesWorkspace` binary preview renders `<Button>` primitives (`rounded-full`, `focus-visible:ring-2`) for `system-file-binary-back` and `system-file-binary-download`.

## Acceptance Criteria

- [x] `SentinelApprovalsPanel` renders `approval-history-filter-{all,approved,denied,revocable}` with counts, uses `<Card variant="glass">`, and wires `approval-history-view-audit` to filter the Sentinel audit log by `runId`.
- [x] `SystemFilesWorkspace` binary preview header uses `<Button>` primitives and dialogs expose `aria-busy` + `<Spinner data-icon="inline-start" />`.
- [x] All controlled files stay within their ratchet ceilings (`sentinel-view.tsx <= 162`, `use-sentinel.ts <= 502`, `system-files-workspace.tsx <= 447`).
- [x] Zero forbidden `Rule` terminology, zero direct API calls in components, full `i18n-coverage.test.ts` compliance, and all Brake 1 gates pass.

## Resolution
- [2026-12-28T14:52:43.919Z] Integrated at ce2adf7 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
