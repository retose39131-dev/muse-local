import type { FormEvent } from "react";
import type { AuditLogEntryDto, AuditLogListResponse } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Spinner } from "../ui/spinner";
import { SentinelAuditEntryCard } from "./sentinel-audit-entry-card";
import { SentinelAuditFiltersCard } from "./sentinel-audit-filters";
import type { SentinelAuditFilters } from "./sentinel-view-model";

export interface SentinelAuditPanelProps {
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
}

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
}: SentinelAuditPanelProps) {
  const { t } = useI18n();
  const summary = audit?.summary;
  const effectiveApplied = appliedFilters ?? filters;
  const securityFilterActive = effectiveApplied.source === "security";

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

      <SentinelAuditFiltersCard
        filters={filters}
        onFiltersChange={onFiltersChange}
        onApplyFilters={onApplyFilters}
        onResetFilters={onResetFilters}
      />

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
            <SentinelAuditEntryCard
              key={entry.id}
              entry={entry}
              onSimulateEntry={onSimulateEntry}
              onCreatePolicyFromEntry={onCreatePolicyFromEntry}
            />
          ))
        )}
      </div>
    </section>
  );
}
