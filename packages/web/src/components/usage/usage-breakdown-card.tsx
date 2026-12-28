import type { ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { EmptyState } from "../ui/empty-state";
import { formatTokens, formatUsd } from "./usage-format";

export interface UsageBreakdownRow {
  id: string;
  testId: string;
  data: Record<string, string>;
  label: ReactNode;
  labelClassName?: string;
  alignCostRight?: boolean;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface UsageBreakdownCardProps {
  title: string;
  testId: string;
  emptyText: string;
  rows: UsageBreakdownRow[];
}

/** Presentational usage breakdown card with EmptyState fallback. */
export function UsageBreakdownCard({
  title,
  testId,
  emptyText,
  rows,
}: UsageBreakdownCardProps) {
  const { t } = useI18n();
  return (
    <div
      data-testid={testId}
      className="min-w-0 rounded-2xl border border-fill-divider bg-fill-primary backdrop-blur"
    >
      <div className="border-b border-fill-divider px-3 py-2.5">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {title}
        </h2>
      </div>
      <div className="muse-scrollbar max-h-72 overflow-y-auto">
        {rows.length === 0 ? (
          <EmptyState description={emptyText} className="px-3 py-6" />
        ) : (
          rows.map((row) => (
            <div
              key={row.id}
              data-testid={row.testId}
              {...row.data}
              className="flex items-center gap-3 border-b border-fill-divider px-3 py-2 text-[12px] last:border-0"
            >
              <span
                className={cn("text-text-secondary", row.labelClassName)}
              >
                {row.label}
              </span>
              <span className="shrink-0 text-text-tertiary">
                {t("{count} calls", { count: row.calls })} ·{" "}
                {t("{count} tokens", {
                  count: formatTokens(row.inputTokens + row.outputTokens),
                })}
              </span>
              <span
                className={cn(
                  "shrink-0 font-mono text-text-secondary",
                  row.alignCostRight && "ml-auto",
                )}
              >
                {formatUsd(row.costUsd)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
