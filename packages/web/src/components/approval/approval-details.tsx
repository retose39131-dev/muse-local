import type { ApprovalDto } from "@muse/shared";
import { formatApprovalParams } from "../../lib/approval-form";
import type { RiskRow, Translate } from "../../lib/approval-display";
import { RiskPreview } from "./risk-preview";

export function ApprovalDetails({
  approval,
  effectiveParams,
  isSensitiveWrite,
  riskRows,
  t,
}: {
  approval: ApprovalDto;
  effectiveParams: Record<string, unknown>;
  isSensitiveWrite: boolean;
  riskRows: Array<{ key: string; label: string; value: string }>;
  t: Translate;
}) {
  if (isSensitiveWrite) {
    return (
      <RiskPreview approval={approval} riskRows={riskRows} t={t} />
    );
  }
  return (
    <div className="rounded-2xl bg-fill-secondary p-3.5">
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">
        {t("Action details")}
      </p>
      <pre
        data-testid="approval-params"
        className="muse-scrollbar mt-1.5 max-h-52 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-5 text-text-secondary"
      >
        {formatApprovalParams(effectiveParams)}
      </pre>
    </div>
  );
}
