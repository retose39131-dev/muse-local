import type { ApprovalDto } from "@muse/shared";
import { formatApprovalParams } from "../../lib/approval-form";
import type { Translate } from "../../lib/approval-display";
import { ApprovalMetadataRows } from "./approval-metadata-rows";
import { RiskPreview } from "./risk-preview";

function hasExtraDisplayParams(
  approval: ApprovalDto,
  params: Record<string, unknown>,
): boolean {
  if (approval.actionKind !== "http") return true;
  const standardKeys = new Set([
    "url",
    "method",
    "operation",
    "policyDomain",
    "eventHookId",
    "eventHookName",
    "client",
  ]);
  return Object.keys(params).some((key) => !standardKeys.has(key));
}

export function ApprovalDetails({
  approval,
  description,
  effectiveParams,
  isSensitiveWrite,
  riskRows,
  t,
}: {
  approval: ApprovalDto;
  description?: string;
  effectiveParams: Record<string, unknown>;
  isSensitiveWrite: boolean;
  riskRows: Array<{ key: string; label: string; value: string }>;
  t: Translate;
}) {
  if (isSensitiveWrite) {
    return <RiskPreview approval={approval} riskRows={riskRows} t={t} />;
  }
  const showRawParams = hasExtraDisplayParams(approval, effectiveParams);
  return (
    <div className="flex flex-col gap-2">
      <ApprovalMetadataRows
        approval={approval}
        description={description}
        t={t}
      />
      {showRawParams ? (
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
      ) : null}
    </div>
  );
}
