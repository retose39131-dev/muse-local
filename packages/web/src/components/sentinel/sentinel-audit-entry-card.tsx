import type { AuditLogEntryDto } from "@muse/shared";
import { localeCode, useI18n } from "../../lib/i18n";
import { sentinelReasonText } from "../../lib/sentinel-reason";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { CodeBlock } from "../ui/code-block";
import { effectBadgeTone, sentinelEffectLabel } from "./sentinel-view-model";

export interface SentinelAuditEntryCardProps {
  entry: AuditLogEntryDto;
  onSimulateEntry?: (entry: AuditLogEntryDto) => void;
  onCreatePolicyFromEntry?: (entry: AuditLogEntryDto) => void;
}

export function SentinelAuditEntryCard({
  entry,
  onSimulateEntry,
  onCreatePolicyFromEntry,
}: SentinelAuditEntryCardProps) {
  const { t, locale } = useI18n();

  return (
    <Card variant="grouped" asChild className="p-3.5">
      <article
        data-testid="audit-entry"
        data-decision={entry.decision}
        data-source={entry.source}
        data-reason-code={entry.reasonCode ?? ""}
        data-target={entry.target}
        data-run-id={entry.runId ?? ""}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={effectBadgeTone(entry.decision)} framed>
            {t(sentinelEffectLabel(entry.decision))}
          </Badge>
          {entry.source === "security" ? (
            <Badge
              tone="warning"
              framed
              data-testid="audit-source-security-badge"
            >
              {t("Security")}
            </Badge>
          ) : null}
          <span className="break-all font-mono text-caption-1 text-text-secondary">
            {entry.actionKind}:{entry.target} {entry.method}
            {entry.path ?? ""}
          </span>
          <span className="ml-auto text-caption-2 text-text-tertiary">
            {new Date(entry.createdAt).toLocaleString(localeCode(locale))}
          </span>
        </div>
        <p className="mt-1.5 text-caption-1 text-text-secondary">
          {sentinelReasonText(entry, t, locale)}
          {entry.policyName ? ` · ${t("policy")} "${entry.policyName}"` : ""}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption-2 text-text-tertiary">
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
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="audit-entry-simulate"
            onClick={() => onSimulateEntry?.(entry)}
          >
            {t("Simulate action")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="audit-entry-create-policy"
            onClick={() => onCreatePolicyFromEntry?.(entry)}
          >
            {t("Create policy")}
          </Button>
        </div>
        <CodeBlock
          code={JSON.stringify(entry.params)}
          language="json"
          className="mt-2 max-h-28 px-2.5 py-1.5 text-caption-2 leading-4 text-text-secondary"
        />
      </article>
    </Card>
  );
}
