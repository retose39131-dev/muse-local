import { FileText } from "lucide-react";
import type { RunDetailResponse, RunStepDetailDto } from "@muse/shared";
import { stepDisplayTitle } from "../../lib/activity-status";
import { useI18n } from "../../lib/i18n";
import { formatTokens, iconForStep, stepStatusLabel } from "../../lib/task-detail";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { MarkdownContent } from "../ui/markdown-content";
import { BrowserDetailBlock } from "./browser-detail-block";

export function TaskDetailStepDetail({
  detail,
  detailStep,
  subagentLabel,
  browserFocused,
  browserBusy,
  browserError,
  onTakeover,
  onRelease,
}: {
  detail: RunDetailResponse;
  detailStep: RunStepDetailDto | null;
  subagentLabel?: string;
  browserFocused: boolean;
  browserBusy: boolean;
  browserError: string | null;
  onTakeover: () => void;
  onRelease: () => void;
}) {
  const { t } = useI18n();
  return (
                <div data-testid="task-detail-step" data-step-id={detailStep?.id}>
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-fill-secondary text-text-secondary">
                      {(() => {
                        const Icon = iconForStep(
                          detailStep?.iconKind ?? "tool",
                          detailStep?.toolName ?? null,
                        );
                        return <Icon className="size-4" />;
                      })()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-[16px] font-semibold tracking-[-0.01em] text-text-primary">
                        {detailStep ? stepDisplayTitle(detailStep, t) : ""}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-text-secondary">
                        <span>{detailStep ? t(stepStatusLabel(detailStep.status)) : ""}</span>
                        {subagentLabel ? (
                          <span className="rounded-full bg-fill-secondary px-2 py-0.5">
                            {subagentLabel}
                          </span>
                        ) : null}
                        {detailStep?.durationMs !== null && detailStep?.durationMs !== undefined ? (
                          <span>{detailStep.durationMs}ms</span>
                        ) : null}
                        {detailStep?.inputTokens !== null &&
                        detailStep?.inputTokens !== undefined ? (
                          <span>
                            {formatTokens(detailStep.inputTokens)} {t("Input")} /{" "}
                            {formatTokens(detailStep.outputTokens ?? 0)} {t("Output")}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {detailStep?.kind === "model" ? (
                    <div
                      data-testid="task-model-step-detail"
                      className="mt-5 flex flex-col gap-5"
                    >
                      {detailStep.reasoning ? (
                        <section>
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                            {t("Reasoning process")}
                          </h4>
                          <p
                            data-testid="task-step-reasoning"
                            className="muse-scrollbar mt-2 max-h-[280px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-fill-divider bg-bg-secondary px-3.5 py-3 text-[12.5px] leading-6 text-text-primary"
                          >
                            {detailStep.reasoning}
                          </p>
                        </section>
                      ) : null}
                      {detailStep.summaryText ? (
                        <section>
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                            {t("Decisions and output")}
                          </h4>
                          <MarkdownContent
                            content={detailStep.summaryText}
                            testId="task-step-summary"
                            className="muse-scrollbar mt-2 max-h-[280px] overflow-auto rounded-xl border border-fill-divider bg-bg-secondary px-3.5 py-3 text-[12.5px] leading-6 text-text-primary"
                          />
                        </section>
                      ) : null}
                      {!detailStep.summaryText &&
                      !detailStep.reasoning &&
                      detailStep.toolCalls.length === 0 &&
                      !detailStep.toolCallSummary &&
                      detailStep.detail?.trim() &&
                      !detailStep.detail.trim().startsWith("{") ? (
                        <section>
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                            {t("Decisions and output")}
                          </h4>
                          <p
                            data-testid="task-step-summary"
                            className="muse-scrollbar mt-2 max-h-[280px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-fill-divider bg-bg-secondary px-3.5 py-3 text-[12.5px] leading-6 text-text-primary"
                          >
                            {detailStep.detail}
                          </p>
                        </section>
                      ) : null}
                      {detailStep.toolCalls.length > 0 ||
                      detailStep.toolCallSummary ? (
                        <section>
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                            {t("Tool calls")}
                          </h4>
                          {detailStep.toolCalls.length > 0 ? (
                            <ul
                              data-testid="task-step-tool-calls"
                              className="mt-2 flex flex-col gap-1.5"
                            >
                              {detailStep.toolCalls.map((call, index) => (
                                <li
                                  key={`${call.name}-${index}`}
                                  className="rounded-xl border border-fill-divider bg-bg-secondary px-3.5 py-2.5"
                                >
                                  <p className="font-mono text-[11.5px] font-semibold text-text-primary">
                                    {call.name}
                                  </p>
                                  {call.argumentsSummary ? (
                                    <p className="mt-0.5 break-words font-mono text-[11px] leading-5 text-text-secondary">
                                      {call.argumentsSummary}
                                    </p>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <pre
                              data-testid="task-step-tool-calls"
                              className="muse-scrollbar mt-2 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-fill-divider bg-bg-secondary px-3.5 py-3 font-mono text-[11.5px] leading-5 text-text-primary"
                            >
                              {detailStep.toolCallSummary}
                            </pre>
                          )}
                        </section>
                      ) : null}
                      {!detailStep.reasoning &&
                      !detailStep.summaryText &&
                      detailStep.toolCalls.length === 0 &&
                      !detailStep.toolCallSummary &&
                      !(detailStep.detail?.trim() &&
                        !detailStep.detail.trim().startsWith("{")) ? (
                        <EmptyState
                          variant="subtle"
                          testId="task-step-empty"
                          description={
                            detailStep.isEmptyModelTurn
                              ? t("Internal scheduling turn with no visible output")
                              : t("No output for this step.")
                          }
                          className="rounded-xl border border-dashed border-fill-divider px-3.5 py-4"
                        />
                      ) : null}
                    </div>
                  ) : (
                    <>
                      {detailStep?.detail ? (
                        <div className="mt-5">
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                            {t("Input")}
                          </h4>
                          <pre className="muse-scrollbar mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-fill-divider bg-bg-secondary px-3.5 py-3 font-mono text-[11.5px] leading-5 text-text-primary">
                            {detailStep.detail}
                          </pre>
                        </div>
                      ) : null}
                      <div className="mt-5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                          {t("Step output")}
                        </h4>
                        {detailStep?.output ? (
                          <pre
                            data-testid="task-step-output"
                            className="muse-scrollbar mt-2 max-h-[320px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-fill-divider bg-bg-secondary px-3.5 py-3 font-mono text-[11.5px] leading-5 text-text-primary"
                          >
                            {detailStep.output}
                          </pre>
                        ) : (
                          <EmptyState
                            variant="subtle"
                            description={t("No output for this step.")}
                            className="mt-2 rounded-xl border border-dashed border-fill-divider px-3.5 py-4"
                          />
                        )}
                      </div>
                    </>
                  )}

                  {detailStep?.error ? (
                    <AlertBanner tone="error" className="mt-4">
                      {detailStep.error}
                    </AlertBanner>
                  ) : null}

                  {detailStep?.artifacts.length ? (
                    <div className="mt-5">
                      <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                        {t("Artifacts")}
                      </h4>
                      <ul className="mt-2 flex flex-col gap-1.5">
                        {detailStep.artifacts.map((artifact) => (
                          <li
                            key={artifact.id}
                            className="flex items-center gap-2 rounded-xl border border-fill-divider bg-bg-secondary px-3 py-2 text-[12px] text-text-primary"
                          >
                            <FileText className="size-3.5 text-text-tertiary" />
                            {artifact.title}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {detailStep?.browserSnapshot || browserFocused ? (
                    <div className="mt-6">
                      <BrowserDetailBlock
                        detail={detail}
                        detailStep={detailStep}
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
