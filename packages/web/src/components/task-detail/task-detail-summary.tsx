import { FileText } from "lucide-react";
import type { RunDetailResponse } from "@muse/shared";
import { displayActivitySummary } from "../../lib/activity-status";
import { useI18n } from "../../lib/i18n";
import { formatDateTime, formatTokens } from "../../lib/task-detail";
import { MarkdownContent } from "../ui/markdown-content";
import { BrowserDetailBlock } from "./browser-detail-block";

export function TaskDetailSummary({
  detail,
  browser,
  browserBusy,
  browserError,
  onTakeover,
  onRelease,
}: {
  detail: RunDetailResponse;
  browser: RunDetailResponse["browser"];
  browserBusy: boolean;
  browserError: string | null;
  onTakeover: () => void;
  onRelease: () => void;
}) {
  const { t } = useI18n();
  return (
                <div data-testid="task-detail-summary">
                  <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-text-primary">
                    {t("Summary")}
                  </h3>
                  <MarkdownContent
                    content={
                      detail.summary ||
                      displayActivitySummary(detail.activitySummary) ||
                      (detail.status === "completed"
                        ? t("This Run finished successfully.")
                        : t("This Run is still in progress."))
                    }
                    testId="task-detail-summary-markdown"
                    className="mt-3 max-w-2xl text-[13.5px] leading-7 text-text-secondary"
                  />
                  <div className="mt-5 flex flex-wrap gap-2 text-[11.5px] text-text-secondary">
                    <span className="rounded-full bg-fill-secondary px-2.5 py-1">
                      {formatTokens(detail.inputTokens)} {t("Input")} /{" "}
                      {formatTokens(detail.outputTokens)} {t("Output")}
                    </span>
                    <span className="rounded-full bg-fill-secondary px-2.5 py-1">
                      {detail.mainSteps.length} {t("steps")}
                    </span>
                    {detail.subagents.length > 0 ? (
                      <span className="rounded-full bg-fill-secondary px-2.5 py-1">
                        {detail.subagents.length} {t("sub-agents")}
                      </span>
                    ) : null}
                    <span className="rounded-full bg-fill-secondary px-2.5 py-1">
                      {formatDateTime(detail.createdAt)}
                    </span>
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
                  {browser ? (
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
