import type { ApprovalDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import {
  resolveApprovalDescription,
  resolveApprovalTitle,
  RISK_CATEGORY_LABELS,
  type RiskRow,
  type Translate,
} from "../../lib/approval-display";

export function RiskPreview({
  approval,
  riskRows,
  t,
}: {
  approval: ApprovalDto;
  riskRows: RiskRow[];
  t: Translate;
}) {
  const { locale } = useI18n();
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
            {resolveApprovalTitle(approval, true, t, locale)}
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
        {approval.sourceName &&
        (approval.sourceKind === "routine" || approval.sourceKind === "event_hook") ? (
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 text-text-secondary">
              {t("Scheduled task")}
            </dt>
            <dd
              data-testid="approval-source-attribution"
              className="min-w-0 flex-1 break-words font-medium text-text-primary"
            >
              {approval.sourceName}
            </dd>
          </div>
        ) : null}
        {approval.policyDomain ? (
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 text-text-secondary">{t("Policy")}</dt>
            <dd className="min-w-0 flex-1 break-all font-mono text-[11.5px] text-text-primary">
              {approval.policyDomain}
            </dd>
          </div>
        ) : null}
        <div className="flex gap-2">
          <dt className="w-28 shrink-0 text-text-secondary">{t("Impact")}</dt>
          <dd className="min-w-0 flex-1 text-text-primary">
            {resolveApprovalDescription(approval, t, locale)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
