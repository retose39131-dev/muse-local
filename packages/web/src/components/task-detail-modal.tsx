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
import { localeCode, useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { LiveBrowserPanel } from "./views/live-browser-panel";
import { Button } from "./ui/button";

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

function statusPill(status: RunStatus): { label: string; className: string } {
  switch (status) {
    case "running":
    case "queued":
      return {
        label: "Running",
        className: "bg-sky-50 text-sky-700 border-sky-200",
      };
    case "completed":
      return {
        label: "Completed",
        className: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    case "failed":
      return {
        label: "Failed",
        className: "bg-red-50 text-red-700 border-red-200",
      };
    case "cancelled":
    case "paused":
      return {
        label: status === "paused" ? "Paused" : "Cancelled",
        className: "bg-zinc-100 text-zinc-600 border-zinc-200",
      };
    case "waiting_approval":
      return {
        label: "Waiting for approval",
        className: "bg-amber-50 text-amber-700 border-amber-200",
      };
    case "waiting_takeover":
      return {
        label: "Waiting for takeover",
        className: "bg-amber-50 text-amber-700 border-amber-200",
      };
    case "budget_exceeded":
      return {
        label: "Budget exceeded",
        className: "bg-amber-50 text-amber-700 border-amber-200",
      };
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

function stepTitle(step: RunStepDetailDto): string {
  if (step.kind === "steering") return "Owner steering";
  if (step.kind === "tool") return step.toolName ?? "Tool call";
  return "Reasoning";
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
      onClose={onClose}
      testId="task-detail-modal"
      overlayClassName="z-[70] bg-zinc-950/25 p-3 backdrop-blur-[3px] sm:p-6"
      panelClassName="flex h-[min(860px,92dvh)] w-[min(1240px,96vw)] flex-col overflow-hidden rounded-[24px] border-[var(--fill-divider)] shadow-[0_32px_90px_-30px_rgba(17,24,39,0.35)]"
    >
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--fill-divider)] px-5 py-4 sm:px-7">
          {status ? (
            <span
              data-testid="task-modal-status"
              className={cn(
                "inline-flex items-center rounded-full border px-2.5 py-1 text-[11.5px] font-medium",
                status.className,
              )}
            >
              {t(status.label)}
            </span>
          ) : null}
          <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[19px]">
            {detail?.title ?? t("Task details")}
          </h2>
          {detail && onOpenThread ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="task-modal-open-thread"
              onClick={() => onOpenThread(detail.threadId)}
              className="h-8 rounded-xl border-[var(--fill-divider)] bg-white px-2.5 text-[11.5px] text-zinc-600"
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
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill-secondary)] text-zinc-500 transition hover:bg-[var(--fill-divider)] hover:text-zinc-900"
          >
            <X className="size-4" />
          </button>
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-zinc-500">
            <Loader2 className="size-4 animate-spin" />
            {t("Loading task details…")}
          </div>
        ) : error || !detail ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <AlertCircle className="size-6 text-red-500" />
            <p className="text-sm text-zinc-600">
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
              className="muse-scrollbar min-h-0 overflow-y-auto border-b border-[var(--fill-divider)] bg-[#fafafa] px-4 py-4 md:border-b-0 md:border-r"
            >
              <button
                type="button"
                data-testid="task-summary-select"
                onClick={() => setSelectedId("summary")}
                className={cn(
                  "mb-3 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition",
                  selectedId === "summary"
                    ? "bg-[var(--fill-divider)]/80 text-[var(--text-primary)] shadow-sm"
                    : "text-zinc-600 hover:bg-[#f1f2f4]",
                )}
              >
                <span className="inline-flex size-6 items-center justify-center rounded-full bg-white text-zinc-700 ring-1 ring-black/5">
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
                  <p className="px-2 py-3 text-[12px] text-zinc-400">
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
                    <li className="flex items-center gap-2.5 px-2.5 py-2 text-[12px] text-zinc-500">
                      <span className="z-10 inline-flex size-6 items-center justify-center rounded-full bg-white text-emerald-600 ring-1 ring-[var(--fill-divider)]">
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
                  className="mt-5 border-t border-[var(--fill-divider)] pt-4"
                >
                  <div className="mb-2 flex items-center gap-2 px-2">
                    <h3 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {t("Sub-agent")} {agent.number}
                    </h3>
                    <span className="text-[10.5px] text-zinc-400">
                      {agent.label}
                    </span>
                  </div>
                  <p className="mb-2 line-clamp-2 px-2 text-[11.5px] leading-5 text-zinc-500">
                    {agent.task}
                  </p>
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
                    <p className="mt-2 rounded-xl bg-white px-3 py-2 text-[11.5px] leading-5 text-zinc-500 ring-1 ring-[var(--fill-divider)]">
                      {agent.summary}
                    </p>
                  ) : null}
                </section>
              ))}

              <button
                type="button"
                data-testid="task-toggle-model-turns"
                aria-pressed={showModelTurns}
                onClick={() => setShowModelTurns((value) => !value)}
                className="mt-5 flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] font-medium text-zinc-500 transition-colors duration-150 hover:bg-[#f1f2f4] hover:text-zinc-800"
              >
                <span
                  className={cn(
                    "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors duration-150",
                    showModelTurns ? "bg-zinc-900" : "bg-zinc-300",
                  )}
                >
                  <span
                    className={cn(
                      "absolute size-3 rounded-full bg-white shadow-sm transition-transform duration-150",
                      showModelTurns ? "translate-x-3.5" : "translate-x-0.5",
                    )}
                  />
                </span>
                {t("显示底层模型轮次")}
              </button>
            </aside>

            <section
              data-testid="task-detail-pane"
              className="muse-scrollbar min-h-0 overflow-y-auto bg-white px-5 py-5 sm:px-8 sm:py-6"
            >
              {selectedStep === null ? (
                <div data-testid="task-detail-summary">
                  <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    {t("Summary")}
                  </h3>
                  <p className="mt-3 max-w-2xl whitespace-pre-wrap text-[13.5px] leading-7 text-zinc-600">
                    {detail.summary ||
                      (detail.status === "completed"
                        ? t("This Run finished successfully.")
                        : t("This Run is still in progress."))}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2 text-[11.5px] text-zinc-500">
                    <span className="rounded-full bg-[var(--fill-secondary)] px-2.5 py-1">
                      {formatTokens(detail.inputTokens)} in /{" "}
                      {formatTokens(detail.outputTokens)} out
                    </span>
                    <span className="rounded-full bg-[var(--fill-secondary)] px-2.5 py-1">
                      {detail.mainSteps.length} {t("steps")}
                    </span>
                    {detail.subagents.length > 0 ? (
                      <span className="rounded-full bg-[var(--fill-secondary)] px-2.5 py-1">
                        {detail.subagents.length} {t("sub-agents")}
                      </span>
                    ) : null}
                    <span className="rounded-full bg-[var(--fill-secondary)] px-2.5 py-1">
                      {formatDateTime(detail.createdAt)}
                    </span>
                  </div>
                  {detail.artifacts.length > 0 ? (
                    <div className="mt-7">
                      <h4 className="text-[12.5px] font-semibold text-zinc-700">
                        {t("Artifacts")}
                      </h4>
                      <ul className="mt-2 flex flex-col gap-2">
                        {detail.artifacts.map((artifact) => (
                          <li
                            key={artifact.id}
                            className="flex items-center gap-2 rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3 py-2 text-[12.5px] text-zinc-700"
                          >
                            <FileText className="size-3.5 text-zinc-400" />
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
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-[var(--fill-secondary)] text-zinc-600">
                      {(() => {
                        const Icon = iconForStep(
                          detailStep?.iconKind ?? "tool",
                          detailStep?.toolName ?? null,
                        );
                        return <Icon className="size-4" />;
                      })()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                        {detailStep ? t(stepTitle(detailStep)) : ""}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-zinc-500">
                        <span>{detailStep ? t(stepStatusLabel(detailStep.status)) : ""}</span>
                        {selectedStep?.subagentLabel ? (
                          <span className="rounded-full bg-[var(--fill-secondary)] px-2 py-0.5">
                            {selectedStep.subagentLabel}
                          </span>
                        ) : null}
                        {detailStep?.durationMs !== null && detailStep?.durationMs !== undefined ? (
                          <span>{detailStep.durationMs}ms</span>
                        ) : null}
                        {detailStep?.inputTokens !== null &&
                        detailStep?.inputTokens !== undefined ? (
                          <span>
                            {formatTokens(detailStep.inputTokens)} in /{" "}
                            {formatTokens(detailStep.outputTokens ?? 0)} out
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
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                            {t("思考过程（Reasoning）")}
                          </h4>
                          <p
                            data-testid="task-step-reasoning"
                            className="muse-scrollbar mt-2 max-h-[280px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3.5 py-3 text-[12.5px] leading-6 text-zinc-700"
                          >
                            {detailStep.reasoning}
                          </p>
                        </section>
                      ) : null}
                      {detailStep.summaryText ? (
                        <section>
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                            {t("决策与输出")}
                          </h4>
                          <p
                            data-testid="task-step-summary"
                            className="muse-scrollbar mt-2 max-h-[280px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3.5 py-3 text-[12.5px] leading-6 text-zinc-700"
                          >
                            {detailStep.summaryText}
                          </p>
                        </section>
                      ) : null}
                      {!detailStep.summaryText &&
                      !detailStep.reasoning &&
                      detailStep.toolCalls.length === 0 &&
                      !detailStep.toolCallSummary &&
                      detailStep.detail?.trim() &&
                      !detailStep.detail.trim().startsWith("{") ? (
                        <section>
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                            {t("决策与输出")}
                          </h4>
                          <p
                            data-testid="task-step-summary"
                            className="muse-scrollbar mt-2 max-h-[280px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3.5 py-3 text-[12.5px] leading-6 text-zinc-700"
                          >
                            {detailStep.detail}
                          </p>
                        </section>
                      ) : null}
                      {detailStep.toolCalls.length > 0 ||
                      detailStep.toolCallSummary ? (
                        <section>
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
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
                                  className="rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3.5 py-2.5"
                                >
                                  <p className="font-mono text-[11.5px] font-semibold text-zinc-700">
                                    {call.name}
                                  </p>
                                  {call.argumentsSummary ? (
                                    <p className="mt-0.5 break-words font-mono text-[11px] leading-5 text-zinc-500">
                                      {call.argumentsSummary}
                                    </p>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <pre
                              data-testid="task-step-tool-calls"
                              className="muse-scrollbar mt-2 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3.5 py-3 font-mono text-[11.5px] leading-5 text-zinc-700"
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
                          className="rounded-xl border border-dashed border-[var(--fill-divider)] px-3.5 py-4 text-[12px] text-zinc-400"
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
                          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                            {t("Input")}
                          </h4>
                          <pre className="muse-scrollbar mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3.5 py-3 font-mono text-[11.5px] leading-5 text-zinc-700">
                            {detailStep.detail}
                          </pre>
                        </div>
                      ) : null}
                      <div className="mt-5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                          {t("Step output")}
                        </h4>
                        {detailStep?.output ? (
                          <pre
                            data-testid="task-step-output"
                            className="muse-scrollbar mt-2 max-h-[320px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3.5 py-3 font-mono text-[11.5px] leading-5 text-zinc-700"
                          >
                            {detailStep.output}
                          </pre>
                        ) : (
                          <p className="mt-2 rounded-xl border border-dashed border-[var(--fill-divider)] px-3.5 py-4 text-[12px] text-zinc-400">
                            {t("No output for this step.")}
                          </p>
                        )}
                      </div>
                    </>
                  )}

                  {detailStep?.error ? (
                    <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] leading-5 text-red-700">
                      {detailStep.error}
                    </p>
                  ) : null}

                  {detailStep?.artifacts.length ? (
                    <div className="mt-5">
                      <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                        {t("Artifacts")}
                      </h4>
                      <ul className="mt-2 flex flex-col gap-1.5">
                        {detailStep.artifacts.map((artifact) => (
                          <li
                            key={artifact.id}
                            className="flex items-center gap-2 rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] px-3 py-2 text-[12px] text-zinc-700"
                          >
                            <FileText className="size-3.5 text-zinc-400" />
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
            ? "bg-[var(--fill-divider)]/80 text-[var(--text-primary)] shadow-sm"
            : "text-zinc-600 hover:bg-[#f1f2f4]",
        )}
      >
        <span
          className={cn(
            "z-10 mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-white ring-1",
            done
              ? "text-emerald-600 ring-emerald-200"
              : failed
                ? "text-red-500 ring-red-200"
                : "text-zinc-500 ring-[var(--fill-divider)]",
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
            {step.kind === "tool"
              ? (step.toolName ?? t("Tool call"))
              : step.kind === "steering"
                ? t("Steering")
                : t("推理")}
          </span>
          <span className="mt-0.5 block text-[10.5px] text-zinc-400">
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
      <p className="rounded-xl border border-dashed border-[var(--fill-divider)] px-3.5 py-4 text-[12px] text-zinc-400">
        {t("This step did not use the Live Browser.")}
      </p>
    );
  }
  return (
    <div data-testid="task-browser-block">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
          {t("Live Browser")}
        </h4>
        <span
          data-testid="task-browser-mode"
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
            browser?.takeoverLocked
              ? "border-amber-200 bg-amber-50 text-amber-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700",
          )}
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              browser?.takeoverLocked ? "bg-amber-500" : "bg-emerald-500",
            )}
          />
          {browser?.takeoverLocked ? t("Takeover active") : t("View only")}
        </span>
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
        <div className="mt-3 overflow-hidden rounded-2xl border border-[var(--fill-divider)] bg-[#fafafa]">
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
        <div className="mt-3 rounded-2xl border border-[var(--fill-divider)] bg-[#fafafa] p-4">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-zinc-700">
            <Globe className="size-4 text-zinc-400" />
            {snapshot?.title ?? browser?.title ?? t("No active page")}
          </div>
          <p className="mt-1 break-all font-mono text-[11px] text-zinc-400">
            {snapshot?.url ?? browser?.url ?? "about:blank"}
          </p>
          {snapshot?.text ? (
            <pre className="muse-scrollbar mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-[var(--fill-divider)] bg-white px-3 py-2.5 font-sans text-[12px] leading-5 text-zinc-600">
              {snapshot.text}
            </pre>
          ) : null}
          {!browser?.available ? (
            <p className="mt-2 text-[11.5px] text-zinc-400">
              {t("Live Browser unavailable")}
            </p>
          ) : null}
        </div>
      )}
      {browserError ? (
        <p className="mt-2 text-[11.5px] text-red-600">{browserError}</p>
      ) : null}
    </div>
  );
}
