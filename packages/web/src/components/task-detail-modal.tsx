import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Circle,
  FileText,
  Globe,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import type {
  RunDetailResponse,
  RunStatus,
  RunStepDetailDto,
  StepIconKind,
} from "@muse/shared";
import { useTaskDetail } from "../hooks/use-task-detail";
import { ModalDialog } from "./ui/modal-dialog";
import { MarkdownContent } from "./ui/markdown-content";
import { localeCode, useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { displayActivitySummary, displayActivityTitle, stepDisplayTitle } from "../lib/activity-status";
import { LiveBrowserPanel } from "./views/live-browser-panel";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Switch } from "./ui/switch";

interface TaskDetailModalProps {
  runId: string;
  onClose: () => void;
  onOpenThread?: (threadId: string) => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

function iconForStep(kind: StepIconKind, toolName: string | null) {
  if (kind === "search") return Search;
  if (kind === "browser") return Globe;
  if (kind === "file" || kind === "artifact") return FileText;
  if (kind === "terminal" || kind === "tool") return toolName ? Wrench : Terminal;
  if (kind === "subagent") return Sparkles;
  if (kind === "approval") return ShieldCheck;
  if (kind === "model" || kind === "options") return Sparkles;
  return Circle;
}

type StatusTone = "accent" | "success" | "danger" | "neutral" | "warning";

function statusPill(status: RunStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case "running":
    case "queued":
      return { label: "Running", tone: "accent" };
    case "completed":
      return { label: "Completed", tone: "success" };
    case "failed":
      return { label: "Failed", tone: "danger" };
    case "cancelled":
    case "paused":
      return {
        label: status === "paused" ? "Paused" : "Cancelled",
        tone: "neutral",
      };
    case "waiting_approval":
      return { label: "Waiting for approval", tone: "warning" };
    case "waiting_takeover":
      return { label: "Waiting for takeover", tone: "warning" };
    case "budget_exceeded":
      return { label: "Budget exceeded", tone: "warning" };
  }
}

function stepStatusLabel(status: RunStepDetailDto["status"]): string {
  switch (status) {
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "denied":
      return "Denied";
    case "waiting_approval":
      return "Waiting for approval";
    case "waiting_takeover":
      return "Waiting for takeover";
    case "paused":
      return "Paused";
    case "cancelled":
      return "Cancelled";
  }
}

export function TaskDetailModal({
  runId,
  onClose,
  onOpenThread,
}: TaskDetailModalProps) {
  const { t } = useI18n();
  const {
    detail,
    loading,
    error,
    load,
    selectedId,
    setSelectedId,
    showModelTurns,
    setShowModelTurns,
    browserBusy,
    browserError,
    visibleMainSteps,
    selectedStep,
    handleTakeover,
    handleRelease,
  } = useTaskDetail(runId);

  const detailStep = selectedStep?.step ?? null;
  const status = detail ? statusPill(detail.status) : null;
  const browser = detail?.browser ?? null;
  const browserFocused =
    selectedStep !== null &&
    (selectedStep.step.iconKind === "browser" ||
      selectedStep.step.browserSnapshot !== null) &&
    browser !== null;

  return (
    <ModalDialog
      title={t("Task details")}
      size="xl"
      onClose={onClose}
      testId="task-detail-modal"
      overlayClassName="p-3 backdrop-blur-[3px] sm:p-6"
      panelClassName="muse-squircle flex h-[min(646px,calc(100dvh-24px))] w-full max-w-[960px] flex-col overflow-hidden rounded-[32px] border border-fill-divider shadow-[0_32px_90px_-30px_rgba(17,24,39,0.35)]"
    >
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-fill-divider px-5 py-4 sm:px-7">
          {status ? (
            <Badge
              data-testid="task-modal-status"
              tone={status.tone}
              framed
              size="md"
              className="text-[11.5px]"
            >
              {t(status.label)}
            </Badge>
          ) : null}
          <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.015em] text-text-primary sm:text-[19px]">
            {detail ? displayActivityTitle(detail.title, t("Untitled task")) : t("Task details")}
          </h2>
          {detail && onOpenThread ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="task-modal-open-thread"
              onClick={() => onOpenThread(detail.threadId)}
              className="h-8 rounded-xl border-fill-divider bg-fill-primary px-2.5 text-[11.5px] text-text-secondary"
            >
              <ArrowUpRight className="size-3.5" />
              {t("Open in chat")}
            </Button>
          ) : null}
          <button
            type="button"
            data-testid="task-modal-close"
            aria-label={t("Close")}
            onClick={onClose}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-secondary text-text-secondary transition hover:bg-[var(--fill-divider)] hover:text-text-primary"
          >
            <X className="size-4" />
          </button>
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-text-secondary">
            <Loader2 className="size-4 animate-spin" />
            {t("Loading task details…")}
          </div>
        ) : error || !detail ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <AlertCircle className="size-6 text-text-destructive" />
            <p className="text-sm text-text-secondary">
              {t("Unable to load task details")}: {error ? t(error) : ""}
            </p>
            <Button type="button" size="sm" onClick={load} className="rounded-xl">
              {t("Retry")}
            </Button>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(250px,32%)_1fr]">
            <aside
              data-testid="task-timeline"
              className="muse-scrollbar min-h-0 overflow-y-auto border-b border-fill-divider bg-bg-secondary px-4 py-4 md:border-b-0 md:border-r"
            >
              <button
                type="button"
                data-testid="task-summary-select"
                onClick={() => setSelectedId("summary")}
                className={cn(
                  "mb-3 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition",
                  selectedId === "summary"
                    ? "bg-[var(--fill-divider)]/80 text-text-primary shadow-sm"
                    : "text-text-secondary hover:bg-fill-secondary-elevated-hover",
                )}
              >
                <span className="inline-flex size-6 items-center justify-center rounded-full bg-fill-primary text-text-primary ring-1 ring-fill-divider">
                  <FileText className="size-3.5" />
                </span>
                <span className="text-[13px] font-medium">{t("Summary")}</span>
              </button>

              <div className="relative">
                <span
                  aria-hidden="true"
                  className="absolute bottom-3 left-[15px] top-3 w-px bg-[var(--fill-divider)]"
                />
                {visibleMainSteps.length === 0 ? (
                  <p className="px-2 py-3 text-[12px] text-text-tertiary">
                    {t("No steps yet.")}
                  </p>
                ) : (
                  <ul className="relative flex flex-col gap-0.5">
                    {visibleMainSteps.map((step) => (
                      <TimelineStepButton
                        key={step.id}
                        step={step}
                        selected={selectedId === `main-${step.id}`}
                        onClick={() => setSelectedId(`main-${step.id}`)}
                      />
                    ))}
                    <li className="flex items-center gap-2.5 px-2.5 py-2 text-[12px] text-text-secondary">
                      <span className="z-10 inline-flex size-6 items-center justify-center rounded-full bg-fill-primary text-text-success ring-1 ring-[var(--fill-divider)]">
                        <Check className="size-3.5" />
                      </span>
                      {detail.status === "completed"
                        ? t("Completed")
                        : t(statusPill(detail.status).label)}
                    </li>
                  </ul>
                )}
              </div>

              {detail.subagents.map((agent) => (
                <section
                  key={agent.index}
                  data-testid="task-subagent-group"
                  data-subagent-index={agent.index}
                  className="mt-5 border-t border-fill-divider pt-4"
                >
                  <div className="mb-2 flex items-center gap-2 px-2">
                    <h3 className="text-[12.5px] font-semibold text-text-primary">
                      {t("Sub-agent")} {agent.number}
                    </h3>
                    <span className="text-[10.5px] text-text-tertiary">
                      {agent.label}
                    </span>
                  </div>
                  <p className="mb-2 line-clamp-2 px-2 text-[11.5px] leading-5 text-text-secondary">
                    {agent.task}
                  </p>
                  {agent.statusPhrase ? (
                    <p
                      data-testid="task-subagent-phrase"
                      data-subagent-index={agent.index}
                      className="mb-2 truncate px-2 text-[11px] leading-4 text-accent"
                    >
                      {agent.statusPhrase}
                    </p>
                  ) : null}
                  <ul className="relative flex flex-col gap-0.5">
                    {agent.steps
                      .filter(
                        (step) =>
                          showModelTurns ||
                          !(step.kind === "model" && step.isEmptyModelTurn),
                      )
                      .map((step) => (
                        <TimelineStepButton
                          key={step.id}
                          step={step}
                          selected={selectedId === `sub-${agent.index}-${step.id}`}
                          onClick={() =>
                            setSelectedId(`sub-${agent.index}-${step.id}`)
                          }
                        />
                      ))}
                  </ul>
                  {agent.summary ? (
                    <p className="mt-2 rounded-xl bg-fill-primary px-3 py-2 text-[11.5px] leading-5 text-text-secondary ring-1 ring-[var(--fill-divider)]">
                      {agent.summary}
                    </p>
                  ) : null}
                </section>
              ))}

              <div className="mt-5 flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] font-medium text-text-secondary transition-colors duration-150 hover:bg-fill-secondary-elevated-hover hover:text-text-primary">
                <Switch
                  checked={showModelTurns}
                  onCheckedChange={setShowModelTurns}
                  ariaLabel={t("显示底层模型轮次")}
                  testId="task-toggle-model-turns"
                  size="sm"
                />
                <span>{t("显示底层模型轮次")}</span>
              </div>
            </aside>

            <section
              data-testid="task-detail-pane"
              className="muse-scrollbar min-h-0 overflow-y-auto bg-fill-primary px-5 py-5 sm:px-8 sm:py-6"
            >
              {selectedStep === null ? (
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
                        onTakeover={() => void handleTakeover()}
                        onRelease={() => void handleRelease()}
                        t={t}
                      />
                    </div>
                  ) : null}
                </div>
              ) : (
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
                        {selectedStep?.subagentLabel ? (
                          <span className="rounded-full bg-fill-secondary px-2 py-0.5">
                            {selectedStep.subagentLabel}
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
                            {t("思考过程（Reasoning）")}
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
                            {t("决策与输出")}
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
                            {t("决策与输出")}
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
                            {t("工具调用")}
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
                        <p
                          data-testid="task-step-empty"
                          className="rounded-xl border border-dashed border-fill-divider px-3.5 py-4 text-[12px] text-text-tertiary"
                        >
                          {detailStep.isEmptyModelTurn
                            ? t("该轮为内部调度，无可见输出")
                            : t("No output for this step.")}
                        </p>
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
                          <p className="mt-2 rounded-xl border border-dashed border-fill-divider px-3.5 py-4 text-[12px] text-text-tertiary">
                            {t("No output for this step.")}
                          </p>
                        )}
                      </div>
                    </>
                  )}

                  {detailStep?.error ? (
                    <p className="mt-4 rounded-xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-3.5 py-2.5 text-[12.5px] leading-5 text-text-destructive">
                      {detailStep.error}
                    </p>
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
                        onTakeover={() => void handleTakeover()}
                        onRelease={() => void handleRelease()}
                        t={t}
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          </div>
        )}
    </ModalDialog>
  );
}

function TimelineStepButton({
  step,
  selected,
  onClick,
}: {
  step: RunStepDetailDto;
  selected: boolean;
  onClick: () => void;
}) {
  const { t } = useI18n();
  const Icon = iconForStep(step.iconKind, step.toolName);
  const done = step.status === "completed";
  const failed = step.status === "failed" || step.status === "denied";
  return (
    <li>
      <button
        type="button"
        data-testid="task-timeline-step"
        data-step-id={step.id}
        data-icon-kind={step.iconKind}
        data-status={step.status}
        onClick={onClick}
        className={cn(
          "relative flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition",
          selected
            ? "bg-[var(--fill-divider)]/80 text-text-primary shadow-sm"
            : "text-text-secondary hover:bg-fill-secondary-elevated-hover",
        )}
      >
        <span
          className={cn(
            "z-10 mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-fill-primary ring-1",
            done
              ? "text-text-success ring-fill-divider"
              : failed
                ? "text-text-destructive ring-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)]"
                : "text-text-secondary ring-[var(--fill-divider)]",
          )}
        >
          {done ? (
            <CheckCircle2 className="size-3.5" />
          ) : (
            <Icon className="size-3.5" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[12.5px] leading-5 font-medium">
            {stepDisplayTitle(step, t)}
          </span>
          <span className="mt-0.5 block text-[10.5px] text-text-tertiary">
            {t(stepStatusLabel(step.status))}
          </span>
        </span>
      </button>
    </li>
  );
}

function BrowserDetailBlock({
  detail,
  detailStep,
  browserBusy,
  browserError,
  onTakeover,
  onRelease,
  t,
}: {
  detail: RunDetailResponse;
  detailStep: RunStepDetailDto | null;
  browserBusy: boolean;
  browserError: string | null;
  onTakeover: () => void;
  onRelease: () => void;
  t: (text: string, vars?: Record<string, string | number>) => string;
}) {
  const browser = detail.browser;
  const snapshot = detailStep?.browserSnapshot ?? null;
  if (!browser && !snapshot) {
    return (
      <p className="rounded-xl border border-dashed border-fill-divider px-3.5 py-4 text-[12px] text-text-tertiary">
        {t("This step did not use the Live Browser.")}
      </p>
    );
  }
  return (
    <div data-testid="task-browser-block">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[12.5px] font-semibold text-text-primary">
          {t("Live Browser")}
        </h4>
        <Badge
          data-testid="task-browser-mode"
          tone={browser?.takeoverLocked ? "warning" : "success"}
          framed
          className="gap-1 px-2 py-0.5 text-[10.5px]"
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              browser?.takeoverLocked ? "bg-text-warning" : "bg-text-success",
            )}
          />
          {browser?.takeoverLocked ? t("Takeover active") : t("View only")}
        </Badge>
        {browser ? (
          <div className="ml-auto flex items-center gap-2">
            {browser.takeoverLocked ? (
              <Button
                type="button"
                size="sm"
                data-testid="task-browser-release"
                disabled={browserBusy}
                onClick={onRelease}
                className="h-8 rounded-xl px-3 text-[11.5px]"
              >
                {t("Hand back to Muse")}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                data-testid="task-browser-takeover"
                disabled={browserBusy || !browser.available}
                onClick={onTakeover}
                className="h-8 rounded-xl px-3 text-[11.5px]"
              >
                {t("Takeover")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
      {browser?.available ? (
        <div className="mt-3 overflow-hidden rounded-2xl border border-fill-divider bg-bg-secondary">
          <LiveBrowserPanel
            browser={browser}
            modal={false}
            embedded
            actionPending={browserBusy}
            error={browserError}
            onToggleModal={() => undefined}
            onClose={() => undefined}
            onTakeover={async () => {
              onTakeover();
              return true;
            }}
            onRelease={async () => {
              onRelease();
              return true;
            }}
          />
        </div>
      ) : (
        <div className="mt-3 rounded-2xl border border-fill-divider bg-bg-secondary p-4">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-text-primary">
            <Globe className="size-4 text-text-tertiary" />
            {snapshot?.title ?? browser?.title ?? t("No active page")}
          </div>
          <p className="mt-1 break-all font-mono text-[11px] text-text-tertiary">
            {snapshot?.url ?? browser?.url ?? "about:blank"}
          </p>
          {snapshot?.text ? (
            <pre className="muse-scrollbar mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-fill-divider bg-fill-primary px-3 py-2.5 font-sans text-[12px] leading-5 text-text-secondary">
              {snapshot.text}
            </pre>
          ) : null}
          {!browser?.available ? (
            <p className="mt-2 text-[11.5px] text-text-tertiary">
              {t("Live Browser unavailable")}
            </p>
          ) : null}
        </div>
      )}
      {browserError ? (
        <p className="mt-2 text-[11.5px] text-text-destructive">{browserError}</p>
      ) : null}
    </div>
  );
}
