import type { FormEvent } from "react";
import { Filter } from "lucide-react";
import type { AuditLogListResponse } from "@muse/shared";
import { localeCode, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { sentinelReasonText } from "../../lib/sentinel-reason";
import { Button } from "../ui/button";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import {
  effectBadge,
  sentinelEffectLabel,
  type SentinelAuditFilters,
} from "./sentinel-view-model";

export function SentinelAuditPanel({
  audit,
  filters,
  onFiltersChange,
  onApplyFilters,
}: {
  audit: AuditLogListResponse | null;
  filters: SentinelAuditFilters;
  onFiltersChange: (next: SentinelAuditFilters) => void;
  onApplyFilters: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="audit-heading">
      <h2
        id="audit-heading"
        className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
      >
        {t("Audit log")}
      </h2>

      <form
        onSubmit={onApplyFilters}
        className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
      >
        <div className="flex items-center gap-2 text-[12px] font-medium text-text-secondary">
          <Filter className="size-3.5 text-text-tertiary" />
          {t("Filters")}
        </div>
        <FieldGroup className="mt-3 grid gap-2.5 sm:grid-cols-2">
          <FormField label={t("Decision")} htmlFor="audit-filter-decision">
            <Select
              id="audit-filter-decision"
              data-testid="audit-filter-decision"
              aria-label={t("Audit decision filter")}
              value={filters.decision}
              onChange={(event) =>
                onFiltersChange({ ...filters, decision: event.target.value })
              }
              className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent"
            >
              <option value="">{t("All decisions")}</option>
              <option value="allow">{t("Allow")}</option>
              <option value="ask">{t("Ask")}</option>
              <option value="deny">{t("Deny")}</option>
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
          <FormField label={t("Source Run")} htmlFor="audit-filter-run">
            <Input
              id="audit-filter-run"
              data-testid="audit-filter-run"
              aria-label={t("Audit run filter")}
              value={filters.runId}
              onChange={(event) =>
                onFiltersChange({ ...filters, runId: event.target.value })
              }
              placeholder={t("Run id")}
              className="h-9 rounded-xl font-mono text-[12px]"
            />
          </FormField>
          <FieldGroup className="grid grid-cols-2 gap-2">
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
        <Button
          type="submit"
          size="sm"
          data-testid="audit-apply-filters"
          className="mt-3 h-8 rounded-lg"
        >
          {t("Apply filters")}
        </Button>
      </form>

      <div className="mt-3 flex items-center justify-between text-[11px] text-text-tertiary">
        <span data-testid="audit-total">
          {t("{count} entry", { count: audit?.total ?? 0 })}
        </span>
        <span>{t("Append-only")}</span>
      </div>

      <div data-testid="audit-list" className="mt-2 flex flex-col gap-2">
        {audit?.entries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-fill-divider px-4 py-5 text-[12.5px] text-text-tertiary">
            {t("No audit entries match these filters.")}
          </div>
        ) : (
          (audit?.entries ?? []).map((entry) => (
            <article
              key={entry.id}
              data-testid="audit-entry"
              data-decision={entry.decision}
              data-target={entry.target}
              data-run-id={entry.runId ?? ""}
              className="rounded-2xl border border-fill-divider bg-fill-primary p-3 shadow-sm backdrop-blur"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase",
                    effectBadge(entry.decision),
                  )}
                >
                  {t(sentinelEffectLabel(entry.decision))}
                </span>
                <span className="break-all font-mono text-[11.5px] text-text-secondary">
                  {entry.actionKind}:{entry.target} {entry.method}
                  {entry.path ?? ""}
                </span>
                <span className="ml-auto text-[10.5px] text-text-tertiary">
                  {new Date(entry.createdAt).toLocaleString(localeCode())}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-text-secondary">
                {sentinelReasonText(entry, t)}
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
              <pre className="muse-scrollbar mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-fill-secondary px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-text-secondary">
                {JSON.stringify(entry.params)}
              </pre>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
