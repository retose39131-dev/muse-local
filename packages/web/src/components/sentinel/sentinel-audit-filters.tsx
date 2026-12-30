import type { FormEvent } from "react";
import { Filter } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import {
  AUDIT_FILTER_REASON_CODES,
  sentinelReasonLabel,
} from "../../lib/sentinel-reason";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import {
  translateAuditSource,
  type SentinelAuditFilters,
} from "./sentinel-view-model";

export function hasActiveAuditFilters(filters: SentinelAuditFilters): boolean {
  return Boolean(
    filters.decision ||
      filters.source ||
      filters.reasonCode ||
      filters.target ||
      filters.runId ||
      filters.from ||
      filters.to,
  );
}

export interface SentinelAuditFiltersCardProps {
  filters: SentinelAuditFilters;
  onFiltersChange: (next: SentinelAuditFilters) => void;
  onApplyFilters: (event: FormEvent<HTMLFormElement>) => void;
  onResetFilters: () => void;
}

export function SentinelAuditFiltersCard({
  filters,
  onFiltersChange,
  onApplyFilters,
  onResetFilters,
}: SentinelAuditFiltersCardProps) {
  const { t } = useI18n();
  const hasActiveFilters = hasActiveAuditFilters(filters);

  return (
    <Card variant="grouped" asChild className="mt-3 p-4">
      <form onSubmit={onApplyFilters}>
        <div className="flex items-center gap-2 text-footnote-medium text-text-secondary">
          <Filter aria-hidden="true" className="size-3.5 text-text-tertiary" />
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
              className="h-9 rounded-12 font-mono text-footnote"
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
              className="h-9 rounded-12 font-mono text-footnote"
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
                className="h-9 rounded-12 text-caption-1"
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
                className="h-9 rounded-12 text-caption-1"
              />
            </FormField>
          </FieldGroup>
        </FieldGroup>
        <div className="mt-3 flex items-center gap-2">
          <Button type="submit" size="sm" data-testid="audit-apply-filters">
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
  );
}
