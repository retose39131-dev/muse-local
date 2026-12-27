import type { ApprovalDto } from "@muse/shared";
import { Badge } from "../ui/badge";
import { RISK_CATEGORY_LABELS, type RiskRow, type Translate } from "../../lib/approval-display";

export function RiskPreview({
  approval,
  riskRows,
  t,
}: {
  approval: ApprovalDto;
  riskRows: Array<{ key: string; label: string; value: string }>;
  t: Translate;
}) {
  return (
    <div
      data-testid="approval-risk-preview"
      data-risk-category={approval.riskCategory ?? ""}
      className="rounded-2xl bg-fill-secondary p-3.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-destructive">
          {t("High-risk approval preview")}
        </span>
        <Badge tone="danger" data-testid="approval-risk-category">
          {t(
            approval.riskCategory
              ? RISK_CATEGORY_LABELS[approval.riskCategory]
              : "Sensitive Write",
          )}
        </Badge>
      </div>
      <dl className="mt-2.5 flex flex-col gap-1.5 text-[12px] leading-5">
        <div className="flex gap-2">
          <dt className="w-28 shrink-0 text-text-secondary">{t("Action")}</dt>
          <dd className="min-w-0 flex-1 font-medium text-text-primary">
            {approval.humanTitle}
          </dd>
        </div>
        {riskRows.map((row) => (
          <div key={row.key} className="flex gap-2">
            <dt className="w-28 shrink-0 text-text-secondary">{row.label}</dt>
            <dd className="min-w-0 flex-1 break-words font-mono text-[11.5px] text-text-primary">
              {row.value}
            </dd>
          </div>
        ))}
        <div className="flex gap-2">
          <dt className="w-28 shrink-0 text-text-secondary">{t("Impact")}</dt>
          <dd className="min-w-0 flex-1 text-text-primary">
            {approval.humanDescription}
          </dd>
        </div>
      </dl>
    </div>
  );
}
