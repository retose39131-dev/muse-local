# Ticket #01: Sentinel Audit Replay Prefill & Formula-Safe JSON/CSV Export

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Sentinel now provides a Policies panel, a zero-side-effect Dry-Run Simulator, and a filterable append-only Audit Log, but the Owner still has to copy target/method/path manually from audit rows to test a policy change or author a rule, and has no structured way to export filtered audit records for offline review.

## Implementation Scope

1. **Formula-Safe Structured Audit Export (`packages/control-plane/src/sentinel/audit-export.ts`, `packages/control-plane/src/sentinel/audit-service.ts`, `packages/control-plane/src/http/routes/sentinel-routes.ts`)**
   - Add a cohesive helper module `packages/control-plane/src/sentinel/audit-export.ts` exporting:
     - `AUDIT_EXPORT_FORMATS = ["json", "csv"] as const;` and `AuditExportFormat`
     - `sanitizeCsvCell(value: unknown): string` neutralizing OWASP CSV formula injection by prefixing cells whose raw text starts with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` before standard RFC 4180 quoting (`"` doubled and wrapped in quotes when needed)
     - `serializeAuditExportCsv(entries: readonly AuditLogEntryDto[]): string` with a stable header row (`id,createdAt,decision,source,actionKind,target,method,path,reasonCode,reason,policyName,runId,approvalId,approvalStatus`)
     - `serializeAuditExportJson(payload: AuditLogListResponse): string`
   - Extend `AuditService` with `exportEntries(query: AuditQuery = {}): AuditLogListResponse` using a safe bounded window (default/cap 1,000 rows, honoring the exact same SQL filters and SQL `summary` aggregate as `list()` without loading unbounded rows via `.all().length`).
   - Extract shared audit-query filter parsing inside `sentinel-routes.ts` and register `GET /api/sentinel/audit/export`:
     - Validate `format` against `AUDIT_EXPORT_FORMATS` (default `"json"`; reject unsupported formats with HTTP 400 `VALIDATION_ERROR`).
     - Validate `from`, `to`, `decision`, `source`, `reasonCode`, `limit` (`<= 1000`), `offset` identically to `GET /api/sentinel/audit`.
     - Return HTTP 200 with `Content-Type: application/json; charset=utf-8` or `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="sentinel-audit-export.<ext>"`, and `Cache-Control: no-store`.
2. **Audit-to-Simulator & Audit-to-Policy Pure Projections (`packages/web/src/components/sentinel/sentinel-view-model.ts`)**
   - Export `auditEntryToSimulatorDraft(entry: AuditLogEntryDto): SentinelSimulatorDraft`:
     - Copies `actionKind`, `target`, `method`, `path: entry.path ?? ""`.
     - Sets `taintMode` to `"prompt_injection"` when `entry.reasonCode` is `"prompt_injection_egress_requires_approval"` or `"prompt_injection_detected"`, `"sensitive_data"` when `entry.reasonCode === "tainted_egress_requires_approval"`, else `"none"`.
   - Export `auditEntryToPolicyDraft(entry: AuditLogEntryDto): Partial<PolicyFormState>`:
     - Builds a concise default `name` and `effect` (`"allow"` for blocked/asked actions, `"deny"` for allowed actions, or `"ask"`), populating `host`/`method`/`path` for `"http"`, `connector`/`action` for `"connector"`, and `target`/`action`/`path` for `"tool"`.
3. **Web API, Hooks & Presentational Audit Actions (`packages/web/src/lib/api/sentinel.ts`, `packages/web/src/hooks/use-sentinel.ts`, `packages/web/src/hooks/use-sentinel-simulator.ts`, `packages/web/src/components/sentinel/sentinel-audit-panel.tsx`, `packages/web/src/components/views/sentinel-view.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`)**
   - Add `sentinelAuditExportUrl(filters, format)` and `exportSentinelAudit(filters, format)` (fetches text via authenticated `/api/sentinel/audit/export?...` using the shared fetch credentials contract) in `packages/web/src/lib/api/sentinel.ts`.
   - Extend `useSentinelSimulator()` with `simulateDraft(nextDraft: SentinelSimulatorDraft)` (sets draft and immediately executes simulation using `nextDraft` directly without stale closure bugs, respecting `requestSeqRef`).
   - Extend `useSentinel()` with `exportingFormat` state (`"json" | "csv" | null`) and `handleExportAudit(format: "json" | "csv")` (triggers blob download from `appliedFilters`, shows localized notice on success/failure, guards against unmount).
   - Update `SentinelAuditPanel` (strictly presentational, zero `api.*`/`fetch` calls, canonical English i18n keys only):
     - Add export buttons `data-testid="audit-export-json"` and `data-testid="audit-export-csv"` (`<Button type="button" variant="outline" size="sm">`) in the audit summary/toolbar row.
     - Add two compact `<Button type="button" variant="ghost" size="sm">` actions on each `audit-entry`: `data-testid="audit-entry-simulate"` (`"Simulate action"`) and `data-testid="audit-entry-create-policy"` (`"Create rule"`).
   - Wire both callbacks in `SentinelView` (prefilling + running the simulator and scrolling to it, or prefilling + focusing the policy form) while keeping **`packages/web/src/components/views/sentinel-view.tsx <= 166` lines** (strict ratchet ceiling!).
   - Add Simplified Chinese translations for all new canonical English keys to `packages/web/src/lib/i18n-zh-extra.ts`.
4. **Structural Guardrail & Loop Skill Sync (`scripts/loop/check-guardrails.mjs`, `.agents/skills/muse-bootstrap-loop/SKILL.md`)**
   - Encode `[sentinel-audit-export]` verifying `GET /api/sentinel/audit/export`, `AUDIT_EXPORT_FORMATS`, `VALIDATION_ERROR`, `Content-Disposition`, `no-store`, and `sanitizeCsvCell` formula neutralization in `audit-export.ts` / `sentinel-routes.ts`.
   - Document `[sentinel-audit-export]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` Hard Guards (satisfies `[guard-doc-sync]` and `[docs-current-state]`).
5. **Tests (TDD Red -> Green)**
   - Add `packages/control-plane/test/ticket01-v13-sentinel-audit-export.test.ts` testing JSON/CSV export filtering, headers (`Content-Disposition`, `Cache-Control: no-store`), HTTP 400 on invalid `format`/`source`/`reasonCode`, and CSV formula-injection neutralization (`=HYPERLINK(...)`, `+cmd`, `-1+1`, `@SUM`, `\t=1`).
   - Add `packages/web/test/ticket01-v13-sentinel-audit-replay.browser.test.tsx` (`@vitest/browser-playwright`) testing `auditEntryToSimulatorDraft` / `auditEntryToPolicyDraft`, clicking `audit-entry-simulate` (verifying prefill + immediate dry-run), clicking `audit-entry-create-policy` (verifying policy form prefill), and triggering `audit-export-json` / `audit-export-csv` in `en` and `zh-CN`.

## Acceptance Criteria

- [x] `GET /api/sentinel/audit/export` validates filters & `format` (`json` | `csv`), rejects invalid values with HTTP 400 `VALIDATION_ERROR`, returns `Content-Disposition: attachment` + `Cache-Control: no-store`, and neutralizes CSV formula-injection prefixes.
- [x] `SentinelAuditPanel` renders `audit-export-json`, `audit-export-csv`, `audit-entry-simulate`, and `audit-entry-create-policy` with zero direct API calls; `SentinelView` wires prefill+simulate and prefill+focus while staying `<= 166` lines.
- [x] `[sentinel-audit-export]` guard is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] New unit/browser tests and all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T10:47:50.434Z] Integrated at 9f9aab1 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
