import { FileText } from "lucide-react";
import type { RunDetailResponse } from "@muse/shared";
import { displayActivitySummary } from "../../lib/activity-status";
import { useI18n } from "../../lib/i18n";
import {
  fallbackRunSummaryKey,
  formatDateTime,
  formatTokens,
  shouldShowSummaryBrowser,
} from "../../lib/task-detail";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { MarkdownContent } from "../ui/markdown-content";
import { BrowserDetailBlock } from "./browser-detail-block";

export function TaskDetailSummary({
  detail,
  stepCount,
  browserBusy,
  browserError,
  onTakeover,
  onRelease,
}: {
  detail: RunDetailResponse;
  stepCount?: number;
  browserBusy: boolean;
  browserError: string | null;
  onTakeover: () => void;
  onRelease: () => void;
}) {
  const { t } = useI18n();
  const displayStepCount = stepCount ?? detail.mainSteps.length;
  const runError = detail.run.error?.trim() || null;
  const showBrowser = shouldShowSummaryBrowser(detail);
  return (
    <div data-testid="task-detail-summary">
      <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-text-primary">
        {t("Summary")}
      </h3>
      <MarkdownContent
        content={
          detail.summary ||
          displayActivitySummary(detail.activitySummary) ||
          t(fallbackRunSummaryKey(detail.status))
        }
        testId="task-detail-summary-markdown"
        className="mt-3 max-w-2xl text-[13.5px] leading-7 text-text-secondary"
      />
      {runError ? (
        <AlertBanner
          tone="error"
          testId="task-detail-error"
          className="mt-4 max-w-2xl break-words"
          message={runError}
        />
      ) : null}
      <div className="mt-5 flex flex-wrap gap-2">
        <Badge tone="neutral" size="md" className="font-normal">
          {formatTokens(detail.inputTokens)} {t("Input")} /{" "}
          {formatTokens(detail.outputTokens)} {t("Output")}
        </Badge>
        <Badge
          tone="neutral"
          size="md"
          data-testid="task-detail-step-count"
          className="font-normal"
        >
          {displayStepCount} {t("steps")}
        </Badge>
        {detail.subagents.length > 0 ? (
          <Badge tone="neutral" size="md" className="font-normal">
            {detail.subagents.length} {t("sub-agents")}
          </Badge>
        ) : null}
        <Badge tone="neutral" size="md" className="font-normal">
          {formatDateTime(detail.createdAt)}
        </Badge>
      </div>
      {detail.artifacts.length > 0 ? (
        <div className="mt-7">
          <h4 className="text-[12.5px] font-semibold text-text-primary">
            {t("Artifacts")}
          </h4>
          <ul className="mt-2 flex flex-col gap-2">
            {detail.artifacts.map((artifact) => (
              <li
                key={artifact.id}
                className="flex items-center gap-2 rounded-xl border border-fill-divider bg-bg-secondary px-3 py-2 text-[12.5px] text-text-primary"
              >
                <FileText className="size-3.5 text-text-tertiary" />
                <span className="truncate">{artifact.title}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {showBrowser ? (
        <div className="mt-7">
          <BrowserDetailBlock
            detail={detail}
            detailStep={null}
            browserBusy={browserBusy}
            browserError={browserError}
            onTakeover={() => void onTakeover()}
            onRelease={() => void onRelease()}
            t={t}
          />
        </div>
      ) : null}
    </div>
  );
}
