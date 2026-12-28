# Ticket #01: Sentinel Security Audit Filtering, SQL Posture Summary & Source Badges

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Muse Local records indirect prompt-injection detections and Stand-in Token violations as `source: "security"` audit entries with dedicated `SentinelReasonCode` values (`prompt_injection_detected`, `prompt_injection_egress_requires_approval`, `tainted_egress_requires_approval`, `security_standin_token_*`). However:
1. `GET /api/sentinel/audit` and `SentinelAuditPanel` cannot filter by `source` (`security` / `rule` / `default`) or `reasonCode`, forcing the Owner to manually scan all audit rows to review security events.
2. `AuditService.list()` computes `total` by loading every matching row ID into JavaScript memory (`.select({ count: sentinelAuditLogs.id }).all().length`) instead of SQL aggregation, and does not return decision/security posture counts.

## Implementation Scope

1. **Shared Sentinel Audit Contract (`packages/shared/src/sentinel.ts`)**
   - Export `AUDIT_SOURCES = ["rule", "default", "security"] as const;` and derive `export type AuditSource = (typeof AUDIT_SOURCES)[number];`.
   - Export `AuditLogSummaryDto`:
     ```ts
     export interface AuditLogSummaryDto {
       total: number;
       allow: number;
       ask: number;
       deny: number;
       security: number;
       promptInjection: number;
     }
     ```
   - Extend `AuditLogListResponse` with optional `summary?: AuditLogSummaryDto;` (optional keeps all existing mock fixtures compatible, while `AuditService.list()` always populates it).
2. **SQL Aggregation & Filtering (`packages/control-plane/src/sentinel/audit-service.ts`, `packages/control-plane/src/http/routes/sentinel-routes.ts`)**
   - Extend `AuditQuery` with `source?: AuditSource;` and `reasonCode?: SentinelReasonCode;`.
   - Apply `eq(sentinelAuditLogs.source, query.source)` and `eq(sentinelAuditLogs.reasonCode, query.reasonCode)` in `AuditService.list()`.
   - Replace the full-row `.all().length` total query with a single SQL aggregate query using `sql<number>` (`count(*)` + conditional `sum(case when ... then 1 else 0 end)`) over the same `where` filter to compute `total` and `summary` (`allow`, `ask`, `deny`, `security`, `promptInjection` counting `reason_code IN ('prompt_injection_detected', 'prompt_injection_egress_requires_approval')`).
   - In `GET /api/sentinel/audit` (`sentinel-routes.ts`), parse and validate optional `source` against `AUDIT_SOURCES` and `reasonCode` against `SENTINEL_REASON_CODES` (return HTTP 400 `VALIDATION_ERROR` on unsupported values) and forward them to `sentinel.listAudit(...)`.
3. **Web API, Hook & Presentational Audit Panel (`packages/web/src/lib/api/sentinel.ts`, `packages/web/src/hooks/use-sentinel.ts`, `packages/web/src/components/sentinel/sentinel-view-model.ts`, `packages/web/src/components/sentinel/sentinel-audit-panel.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`)**
   - Extend `sentinelApi.sentinelAudit` filters with `source?: string; reasonCode?: string;`.
   - Extend `SentinelAuditFilters` and `useSentinel().filters` with `source: ""` and `reasonCode: ""`, and expose `handleQuickFilterSource(source: string)` (updates `filters.source` and immediately invokes `loadAudit` with the updated filter object).
   - Keep `packages/web/src/components/views/sentinel-view.tsx` at or below its 187-line ratchet ceiling (wire `onQuickFilterSource={handleQuickFilterSource}` cleanly without growing past 187 lines!).
   - In `SentinelAuditPanel` (strictly presentational, zero `api.*` calls, `shadcn/ui` components only, zero CJK keys):
     - Render a compact posture summary bar (`data-testid="sentinel-audit-summary"`) above the audit list displaying counts from `audit?.summary` (or zero-safe fallback) for Allow, Ask, Deny, Security, and Prompt injection using `<Badge>` plus a toggleable `<Button type="button" variant={filters.source === "security" ? "default" : "outline"} size="sm" data-testid="audit-summary-security" aria-pressed={filters.source === "security"}>` that one-click toggles `source="security"`.
     - Add `Source` (`data-testid="audit-filter-source"`) and `Reason` (`data-testid="audit-filter-reason"`) `<Select>` controls inside `FieldGroup` + `FormField` (covering `All sources` / `Security` / `Policy rule` / `Default`, and `All reasons` / `prompt_injection_detected` / `prompt_injection_egress_requires_approval` / `tainted_egress_requires_approval` / `sensitive_write_always_requires_approval` / `security_standin_token_cross_domain`).
     - Add a Reset filters button (`data-testid="audit-reset-filters"`) when any filter is active.
     - Add `data-source={entry.source}` and `data-reason-code={entry.reasonCode ?? ""}` attributes on each `audit-entry` article, and render `<Badge tone="warning" framed data-testid="audit-source-security-badge">{t("Security")}</Badge>` when `entry.source === "security"`.
   - Add all new canonical English keys' Simplified Chinese translations to `packages/web/src/lib/i18n-zh-extra.ts` (must pass `i18n-coverage.test.ts` and `[i18n-keys]`).
4. **Tests (TDD Red -> Green)**
   - Add `packages/control-plane/test/ticket01-v11-sentinel-audit-filter.test.ts` verifying SQL `summary` aggregation, `source` and `reasonCode` filtering via both `AuditService.list()` and HTTP `GET /api/sentinel/audit` (including 400 validation errors on invalid `source`/`reasonCode`).
   - Add `packages/web/test/ticket01-v11-sentinel-audit-filter.browser.test.tsx` (`@vitest/browser-playwright`) verifying `sentinel-audit-summary` counts, one-click `audit-summary-security` filtering, `audit-filter-source` / `audit-filter-reason` submission, `audit-source-security-badge`, and zero CJK key leakage in `en` locale.

## Acceptance Criteria

- [x] `GET /api/sentinel/audit` accepts and validates `source` and `reasonCode`, rejects invalid values with HTTP 400 `VALIDATION_ERROR`, and returns accurate SQL-aggregated `total` and `summary` counts without loading all rows into memory.
- [x] `SentinelAuditPanel` renders `sentinel-audit-summary`, one-click `audit-summary-security` toggle, `audit-filter-source` and `audit-filter-reason` selects, and `audit-source-security-badge` on security entries using `shadcn/ui` primitives with zero direct API calls.
- [x] `packages/web/src/components/views/sentinel-view.tsx` stays `<= 187` lines and all new translation keys are canonical English with full `zh-CN` coverage.
- [x] New Control Plane unit tests and Web browser tests pass, along with all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`).

## Resolution
- [2026-12-28T02:11:52.782Z] Integrated at 2500204 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
