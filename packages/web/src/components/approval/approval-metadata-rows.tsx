import type { ApprovalDto } from "@muse/shared";
import type { Translate } from "../../lib/approval-display";
import { cn } from "../../lib/utils";

interface MetadataEntry {
  key: string;
  label: string;
  value: string;
  mono?: boolean;
}

export function buildApprovalMetadataRows(
  approval: ApprovalDto,
  t: Translate,
): MetadataEntry[] {
  const rows: MetadataEntry[] = [];
  if (approval.actionKind === "http") {
    rows.push({
      key: "host",
      label: t("Host"),
      value: approval.site ?? approval.target,
      mono: true,
    });
    rows.push({
      key: "method",
      label: t("Method"),
      value: approval.method.toUpperCase(),
      mono: true,
    });
    rows.push({
      key: "path",
      label: t("Path"),
      value: approval.path || "/",
      mono: true,
    });
  } else {
    rows.push({
      key: "target",
      label: t("Target"),
      value: approval.target,
      mono: true,
    });
    rows.push({
      key: "action",
      label: t("Action"),
      value: approval.method,
      mono: true,
    });
    if (approval.path) {
      rows.push({
        key: "path",
        label: t("Path"),
        value: approval.path,
        mono: true,
      });
    }
  }
  if (approval.policyDomain) {
    rows.push({
      key: "policy",
      label: t("Policy"),
      value: approval.policyDomain,
      mono: true,
    });
  }
  return rows;
}

function stripScheduledSuffix(description: string, sourceName: string): string {
  return description
    .replace(new RegExp(`\\s*该请求来自预定任务[“"]${sourceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[”"]。?$`), "")
    .replace(new RegExp(`\\s*This request comes from scheduled task "${sourceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\.?$`), "")
    .trim();
}

export function ApprovalMetadataRows({
  approval,
  description,
  t,
}: {
  approval: ApprovalDto;
  description?: string;
  t: Translate;
}) {
  const rows = buildApprovalMetadataRows(approval, t);
  const showSource =
    (approval.sourceKind === "routine" || approval.sourceKind === "event_hook") &&
    Boolean(approval.sourceName);
  const cleanDescription =
    description && showSource && approval.sourceName
      ? stripScheduledSuffix(description, approval.sourceName)
      : description;

  return (
    <div
      data-testid="approval-metadata-rows"
      className="flex flex-col gap-2.5 rounded-2xl bg-fill-secondary p-3.5"
    >
      {cleanDescription ? (
        <p className="break-words text-[12px] leading-5 text-text-secondary">
          {cleanDescription}
        </p>
      ) : null}
      {showSource ? (
        <p
          data-testid="approval-source-attribution"
          className="text-[11.5px] font-medium text-text-primary"
        >
          {t("Scheduled task: {name}", { name: approval.sourceName! })}
        </p>
      ) : null}
      <dl className="flex flex-col gap-2 text-[12px] leading-5">
        {rows.map((row) => (
          <div key={row.key} className="flex flex-col gap-0.5">
            <dt className="text-[11px] font-medium text-text-tertiary">
              {row.label}
            </dt>
            <dd
              className={cn(
                "text-[12px] text-text-primary",
                row.mono ? "break-all font-mono" : "break-words",
              )}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
