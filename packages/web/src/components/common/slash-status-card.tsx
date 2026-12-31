import type { ParsedSlashStatus } from "../../lib/slash-status";
import { cn } from "../../lib/utils";

export interface SlashStatusCardProps {
  status: ParsedSlashStatus;
}

/**
 * Pure presentational two-column `/status` metrics table matching Cloud Muse's
 * status bubble layout.
 */
export function SlashStatusCard({ status }: SlashStatusCardProps) {
  return (
    <dl
      data-testid="slash-status-card"
      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-8 gap-y-1.5 py-0.5 text-footnote leading-5"
    >
      {status.rows.map((row) => (
        <div key={row.key} className="contents" data-status-key={row.key}>
          <dt className="text-text-tertiary">{row.label}</dt>
          <dd
            className={cn(
              "tabular-nums text-left",
              row.emphasized
                ? "font-semibold text-text-primary"
                : "text-text-secondary",
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
