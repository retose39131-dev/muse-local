import type { FormEvent } from "react";
import { Filter } from "lucide-react";
import type { AuditLogEntryDto, AuditLogListResponse } from "@muse/shared";
import { localeCode, useI18n } from "../../lib/i18n";
import {
  AUDIT_FILTER_REASON_CODES,
  sentinelReasonLabel,
  sentinelReasonText,
} from "../../lib/sentinel-reason";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import {
  effectBadgeTone,
  sentinelEffectLabel,
  translateAuditSource,
  type SentinelAuditFilters,
} from "./sentinel-view-model";

export function SentinelAuditPanel({
  audit,
  filters,
  appliedFilters,
  exportingFormat = null,
  onFiltersChange,
  onApplyFilters,
  onQuickFilterSource,
  onResetFilters,
  onExportAudit,
  onSimulateEntry,
  onCreatePolicyFromEntry,
}: {
  audit: AuditLogListResponse | null;
  filters: SentinelAuditFilters;
  appliedFilters?: SentinelAuditFilters;
  exportingFormat?: "json" | "csv" | null;
  onFiltersChange: (next: SentinelAuditFilters) => void;
  onApplyFilters: (event: FormEvent<HTMLFormElement>) => void;
  onQuickFilterSource: (source: string) => void;
  onResetFilters: () => void;
  onExportAudit?: (format: "json" | "csv") => void;
  onSimulateEntry?: (entry: AuditLogEntryDto) => void;
  onCreatePolicyFromEntry?: (entry: AuditLogEntryDto) => void;
}) {
  const { t, locale } = useI18n();
  const summary = audit?.summary;
  const effectiveApplied = appliedFilters ?? filters;
  const securityFilterActive = effectiveApplied.source === "security";
  const hasActiveFilters = Boolean(
    filters.decision ||
      filters.source ||
      filters.reasonCode ||
      filters.target ||
      filters.runId ||
      filters.from ||
      filters.to,
  );
  return (
    <section aria-labelledby="audit-heading">
      <h2
        id="audit-heading"
        className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
      >
        {t("Audit log")}
      </h2>

      <div
        data-testid="sentinel-audit-summary"
        className="mt-3 flex flex-wrap items-center gap-1.5"
      >
        <Badge tone="success" framed>
          {t("Allow")} {summary?.allow ?? 0}
        </Badge>
        <Badge tone="warning" framed>
          {t("Ask")} {summary?.ask ?? 0}
        </Badge>
        <Badge tone="danger" framed>
          {t("Deny")} {summary?.deny ?? 0}
        </Badge>
        <Button
          type="button"
          variant={securityFilterActive ? "default" : "outline"}
          size="sm"
          data-testid="audit-summary-security"
          aria-pressed={securityFilterActive}
          onClick={() =>
            onQuickFilterSource(securityFilterActive ? "" : "security")
          }
        >
          {t("Security")} {summary?.security ?? 0}
        </Button>
        <Badge
          tone="warning"
          framed
          data-testid="audit-summary-prompt-injection"
        >
          {t("Prompt injection")} {summary?.promptInjection ?? 0}
        </Badge>
        <div className="ml-auto flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="audit-export-json"
            aria-busy={exportingFormat === "json"}
            disabled={exportingFormat !== null}
            onClick={() => onExportAudit?.("json")}
          >
            {exportingFormat === "json" ? (
              <Spinner data-icon="inline-start" />
            ) : null}
            {t("Export JSON")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="audit-export-csv"
            aria-busy={exportingFormat === "csv"}
            disabled={exportingFormat !== null}
            onClick={() => onExportAudit?.("csv")}
          >
            {exportingFormat === "csv" ? (
              <Spinner data-icon="inline-start" />
            ) : null}
            {t("Export CSV")}
          </Button>
        </div>
      </div>

      <Card variant="glass" asChild>
        <form onSubmit={onApplyFilters} className="mt-3 p-4 shadow-sm">
        <div className="flex items-center gap-2 text-[12px] font-medium text-text-secondary">
          <Filter className="size-3.5 text-text-tertiary" />
          {t("Filters")}
        </div>
        <FieldGroup columns={2} className="mt-3 gap-2.5">
          <FormField label={t("Decision")} htmlFor="audit-filter-decision">
            <Select
              id="audit-filter-decision"
              data-testid="audit-filter-decision"
              aria-label={t("Audit decision filter")}
              variant="outline"
              value={filters.decision}
              onChange={(event) =>
                onFiltersChange({ ...filters, decision: event.target.value })
              }
            >
              <option value="">{t("All decisions")}</option>
              <option value="allow">{t("Allow")}</option>
              <option value="ask">{t("Ask")}</option>
              <option value="deny">{t("Deny")}</option>
            </Select>
          </FormField>
          <FormField label={t("Source")} htmlFor="audit-filter-source">
            <Select
              id="audit-filter-source"
              data-testid="audit-filter-source"
              aria-label={t("Audit source filter")}
              variant="outline"
              value={filters.source}
              onChange={(event) =>
                onFiltersChange({ ...filters, source: event.target.value })
              }
            >
              <option value="">{t("All sources")}</option>
              <option value="security">{translateAuditSource("security", t)}</option>
              <option value="rule">{translateAuditSource("rule", t)}</option>
              <option value="default">{translateAuditSource("default", t)}</option>
            </Select>
          </FormField>
          <FormField label={t("Reason")} htmlFor="audit-filter-reason">
            <Select
              id="audit-filter-reason"
              data-testid="audit-filter-reason"
              aria-label={t("Audit reason filter")}
              variant="outline"
              value={filters.reasonCode}
              onChange={(event) =>
                onFiltersChange({ ...filters, reasonCode: event.target.value })
              }
            >
              <option value="">{t("All reasons")}</option>
              {AUDIT_FILTER_REASON_CODES.map((code) => (
                <option key={code} value={code}>
                  {sentinelReasonLabel(code, t)}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label={t("Target")} htmlFor="audit-filter-target">
            <Input
              id="audit-filter-target"
              data-testid="audit-filter-target"
              aria-label={t("Audit target filter")}
              value={filters.target}
              onChange={(event) =>
                onFiltersChange({ ...filters, target: event.target.value })
              }
              placeholder={t("gmail or example.com")}
              className="h-9 rounded-xl font-mono text-[12px]"
            />
          </FormField>
          <FormField label={t("Source Run")} htmlFor="audit-filter-run-id">
            <Input
              id="audit-filter-run-id"
              data-testid="audit-filter-run-id"
              aria-label={t("Audit run filter")}
              value={filters.runId}
              onChange={(event) =>
                onFiltersChange({ ...filters, runId: event.target.value })
              }
              placeholder={t("Run id")}
              className="h-9 rounded-xl font-mono text-[12px]"
            />
          </FormField>
          <FieldGroup columns={2} className="gap-2">
            <FormField label={t("From")} htmlFor="audit-filter-from">
              <Input
                id="audit-filter-from"
                data-testid="audit-filter-from"
                aria-label={t("Audit from filter")}
                value={filters.from}
                onChange={(event) =>
                  onFiltersChange({ ...filters, from: event.target.value })
                }
                placeholder={t("ISO time")}
                className="h-9 rounded-xl text-[11.5px]"
              />
            </FormField>
            <FormField label={t("To")} htmlFor="audit-filter-to">
              <Input
                id="audit-filter-to"
                data-testid="audit-filter-to"
                aria-label={t("Audit to filter")}
                value={filters.to}
                onChange={(event) =>
                  onFiltersChange({ ...filters, to: event.target.value })
                }
                placeholder={t("ISO time")}
                className="h-9 rounded-xl text-[11.5px]"
              />
            </FormField>
          </FieldGroup>
        </FieldGroup>
        <div className="mt-3 flex items-center gap-2">
          <Button
            type="submit"
            size="sm"
            data-testid="audit-apply-filters"
          >
            {t("Apply filters")}
          </Button>
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="audit-reset-filters"
              onClick={onResetFilters}
            >
              {t("Reset filters")}
            </Button>
          ) : null}
        </div>
        </form>
      </Card>

      <div className="mt-3 flex items-center justify-between text-[11px] text-text-tertiary">
        <span data-testid="audit-total">
          {t("{count} entry", { count: audit?.total ?? 0 })}
        </span>
        <span>{t("Append-only")}</span>
      </div>

      <div data-testid="audit-list" className="mt-2 flex flex-col gap-2">
        {audit?.entries.length === 0 ? (
          <EmptyState
            testId="sentinel-audit-empty"
            description={t("No audit entries match these filters.")}
            className="rounded-2xl border border-dashed border-fill-divider py-5"
          />
        ) : (
          (audit?.entries ?? []).map((entry) => (
            <Card key={entry.id} variant="glass" asChild>
              <article
                data-testid="audit-entry"
                data-decision={entry.decision}
                data-source={entry.source}
                data-reason-code={entry.reasonCode ?? ""}
                data-target={entry.target}
                data-run-id={entry.runId ?? ""}
                className="p-3 shadow-sm"
              >
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={effectBadgeTone(entry.decision)} framed>
                  {t(sentinelEffectLabel(entry.decision))}
                </Badge>
                {entry.source === "security" ? (
                  <Badge
                    tone="warning"
                    framed
                    data-testid="audit-source-security-badge"
                  >
                    {t("Security")}
                  </Badge>
                ) : null}
                <span className="break-all font-mono text-[11.5px] text-text-secondary">
                  {entry.actionKind}:{entry.target} {entry.method}
                  {entry.path ?? ""}
                </span>
                <span className="ml-auto text-[10.5px] text-text-tertiary">
                  {new Date(entry.createdAt).toLocaleString(localeCode(locale))}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-text-secondary">
                {sentinelReasonText(entry, t, locale)}
                {entry.policyName ? ` · ${t("policy")} "${entry.policyName}"` : ""}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-text-tertiary">
                <span>
                  {t("Run")} {entry.runId ?? "—"}
                </span>
                {entry.approvalId ? (
                  <span>
                    {t("Approval")}: {t(entry.approvalStatus ?? "pending")}
                    {entry.approvalFeedback ? ` (${entry.approvalFeedback})` : ""}
                  </span>
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="audit-entry-simulate"
                  onClick={() => onSimulateEntry?.(entry)}
                >
                  {t("Simulate action")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="audit-entry-create-policy"
                  onClick={() => onCreatePolicyFromEntry?.(entry)}
                >
                  {t("Create policy")}
                </Button>
              </div>
              <pre className="muse-scrollbar mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-fill-secondary px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-text-secondary">
                {JSON.stringify(entry.params)}
              </pre>
              </article>
            </Card>
          ))
        )}
      </div>
    </section>
  );
}
