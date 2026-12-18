import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Gauge,
  Inbox,
  Mic,
  Monitor,
  Paperclip,
  Pause,
  Plus,
  ShieldCheck,
  Square,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import type {
  ArtifactDto,
  AttachmentDto,
  ChatMessageDto,
  RunDto,
  RunStepDto,
} from "@muse/shared";
import { api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { useThreadChat } from "../../lib/use-thread-chat";
import { cn } from "../../lib/utils";
import {
  ArtifactCard,
  ArtifactPreviewModal,
} from "../artifact-preview";
import { ApprovalCard } from "../approval-card";
import { RichMessageContent } from "../rich-cards";
import { Button } from "../ui/button";
import { LiveBrowserPanel } from "./live-browser-panel";

interface MainChatViewProps {
  ownerName?: string;
  threadId?: string;
  pendingSend?: { id: number; threadId: string; text: string } | null;
  onPendingSendConsumed?: () => void;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTokenCount(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(value);
}

const SUGGESTIONS = [
  {
    title: "Plan my week",
    prompt: "Review my calendar for next week and suggest a balanced plan.",
    icon: CalendarDays,
  },
  {
    title: "Triage my inbox",
    prompt: "Summarize the important emails from today and draft replies for approval.",
    icon: Inbox,
  },
  {
    title: "Build a deliverable",
    prompt: "Turn these notes into a clean report and publish it to the Library.",
    icon: FileSpreadsheet,
  },
] as const;

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function runStatusLabel(status: RunDto["status"]): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "waiting_approval":
      return "Waiting for approval";
    case "waiting_takeover":
      return "Owner takeover";
    case "budget_exceeded":
      return "Budget exceeded";
    case "paused":
      return "Paused";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
  }
}

function runStatusStyles(status: RunDto["status"]): {
  label: string;
  badge: string;
  dot: string;
} {
  switch (status) {
    case "queued":
      return {
        label: runStatusLabel(status),
        badge: "border-amber-200/80 bg-amber-50 text-amber-700",
        dot: "bg-amber-500",
      };
    case "running":
      return {
        label: runStatusLabel(status),
        badge: "border-sky-200/80 bg-sky-50 text-sky-700",
        dot: "bg-sky-500 animate-pulse-soft",
      };
    case "waiting_approval":
    case "waiting_takeover":
      return {
        label: runStatusLabel(status),
        badge: "border-amber-200/80 bg-amber-50 text-amber-700",
        dot: "bg-amber-500 animate-pulse-soft",
      };
    case "budget_exceeded":
      return {
        label: runStatusLabel(status),
        badge: "border-amber-300/80 bg-amber-50 text-amber-800",
        dot: "bg-amber-500",
      };
    case "paused":
      return {
        label: runStatusLabel(status),
        badge: "border-amber-200/80 bg-amber-50 text-amber-700",
        dot: "bg-amber-500",
      };
    case "completed":
      return {
        label: runStatusLabel(status),
        badge: "border-emerald-200/80 bg-emerald-50 text-emerald-700",
        dot: "bg-emerald-500",
      };
    case "failed":
      return {
        label: runStatusLabel(status),
        badge: "border-red-200/80 bg-red-50 text-red-700",
        dot: "bg-red-500",
      };
    case "cancelled":
      return {
        label: runStatusLabel(status),
        badge: "border-zinc-200/80 bg-zinc-100 text-zinc-600",
        dot: "bg-zinc-400",
      };
  }
}

function stepStatusLabel(status: RunStepDto["status"]): string {
  switch (status) {
    case "running":
      return "In progress";
    case "waiting_approval":
      return "Waiting approval";
    case "waiting_takeover":
      return "Takeover paused";
    case "completed":
      return "Done";
    case "denied":
      return "Denied";
    case "failed":
      return "Failed";
    case "paused":
      return "Paused";
    case "cancelled":
      return "Cancelled";
  }
}

function formatDuration(durationMs: number | null): string | null {
  if (durationMs === null) return null;
  if (durationMs < 1_000) return `${durationMs}ms`;
  return `${(durationMs / 1_000).toFixed(1)}s`;
}

function stepLabel(step: RunStepDto): string {
  if (step.kind === "steering") return "Steering";
  if (step.kind === "tool") return step.toolName ?? "Tool call";
  return "Reasoning";
}

function RunStepRow({ step }: { step: RunStepDto }) {
  const { t } = useI18n();
  const isSteering = step.kind === "steering";
  const isTool = step.kind === "tool";
  const duration = formatDuration(step.durationMs);
  return (
    <li
      data-testid="run-step"
      data-kind={step.kind}
      data-tool={step.toolName ?? ""}
      data-status={step.status}
      className="flex items-start gap-2.5 py-2"
    >
      <span
        className={cn(
          "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
          step.status === "completed"
            ? "bg-emerald-500"
            : step.status === "running"
              ? "bg-sky-500 animate-pulse-soft"
              : step.status === "failed" || step.status === "denied"
                ? "bg-red-500"
                : "bg-amber-500",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-zinc-600 dark:text-zinc-300">
          {isTool ? (
            <Wrench className="h-3 w-3 shrink-0 text-zinc-400" />
          ) : isSteering ? null : (
            <Terminal className="h-3 w-3 shrink-0 text-zinc-400" />
          )}
          <span
            className={cn(
              "font-medium",
              isTool && "font-mono text-[11px] text-zinc-700",
            )}
          >
            {t(stepLabel(step))}
          </span>
          {!isSteering && !isTool && step.provider ? (
            <span className="truncate font-mono text-[10.5px] text-zinc-400">
              {step.provider}/{step.model}
            </span>
          ) : null}
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
              step.status === "running"
                ? "bg-sky-50 text-sky-700"
                : step.status === "waiting_approval" ||
                    step.status === "waiting_takeover"
                  ? "bg-amber-50 text-amber-700"
                  : step.status === "failed" || step.status === "denied"
                    ? "bg-red-50 text-red-700"
                    : "bg-zinc-100 text-zinc-500",
            )}
          >
            {t(stepStatusLabel(step.status))}
          </span>
          {duration ? (
            <span className="text-zinc-400">{duration}</span>
          ) : null}
          {step.kind === "model" &&
          step.status === "completed" &&
          step.inputTokens !== null &&
          step.outputTokens !== null ? (
            <span className="text-zinc-400">
              {step.inputTokens + step.outputTokens} {t("tokens")}
            </span>
          ) : null}
        </div>
        {isSteering && step.detail ? (
          <p
            data-testid="run-step-input"
            className="mt-1 break-words text-[11.5px] leading-4 text-zinc-500"
          >
            {step.detail}
          </p>
        ) : null}
        {isTool && step.detail ? (
          <code
            data-testid="run-step-input"
            className="mt-1 block break-all rounded-md bg-zinc-100/80 px-2 py-1 font-mono text-[10.5px] leading-4 text-zinc-600"
          >
            {step.detail}
          </code>
        ) : null}
        {step.error ? (
          <p
            data-testid="run-step-error"
            className="mt-1 break-words text-[11px] leading-4 text-red-600"
          >
            {translateError(step.error)}
          </p>
        ) : null}
        {isTool && step.output ? (
          <pre
            data-testid="run-step-output"
            className="muse-scrollbar mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-100 bg-white/70 px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-zinc-600"
          >
            {step.output}
          </pre>
        ) : null}
      </div>
    </li>
  );
}

function computeGoalProgress(run: RunDto): number {
  switch (run.status) {
    case "completed":
    case "failed":
      return 100;
    case "paused":
    case "cancelled":
      return 50;
    case "waiting_approval":
    case "waiting_takeover":
      return 60;
    case "budget_exceeded":
      return 60;
    case "queued":
      return 5;
    case "running": {
      const completedSteps = run.steps.filter(
        (step) => step.kind !== "steering" && step.status === "completed",
      ).length;
      return Math.min(90, 20 + completedSteps * 20);
    }
  }
}

function RunStepsPanel({ run, isBusy }: { run: RunDto; isBusy: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  const completed = run.steps.filter(
    (step) => step.status === "completed",
  ).length;
  const active = run.steps.filter((step) => step.status === "running").length;
  return (
    <div
      data-testid="run-steps"
      className="mt-2 rounded-xl border border-zinc-100 bg-zinc-50/60 dark:border-white/[0.06] dark:bg-white/[0.02]"
    >
      <button
        type="button"
        data-testid="toggle-run-steps"
        aria-expanded={open}
        aria-label={open ? t("Collapse action log") : t("Expand action log")}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] font-medium text-zinc-500 transition hover:text-zinc-800"
      >
        <span>{t("Action log")}</span>
        <span className="text-[10.5px] font-normal text-zinc-400">
          {t("{count} done", { count: completed })}
          {active > 0 ? ` · ${t("{count} running", { count: active })}` : ""}
        </span>
        {isBusy ? (
          <span className="ml-auto inline-flex items-center gap-1 text-[10.5px] font-normal text-sky-600">
            <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-sky-500" />
            {t("live")}
          </span>
        ) : null}
        {open ? (
          <ChevronDown className={cn("h-3.5 w-3.5", !isBusy && "ml-auto")} />
        ) : (
          <ChevronRight className={cn("h-3.5 w-3.5", !isBusy && "ml-auto")} />
        )}
      </button>
      {open ? (
        <ul
          data-testid="run-step-list"
          className="muse-scrollbar max-h-72 divide-y divide-zinc-100 overflow-y-auto border-t border-zinc-100 px-3 py-0.5"
        >
          {run.steps.map((step) => (
            <RunStepRow key={step.id} step={step} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function RunStatusCard({
  run,
  goal,
  active,
  browserLive,
  actionPending,
  onPause,
  onCancel,
  onRelax,
  onOpenBrowser,
}: {
  run: RunDto;
  goal: string | null;
  active: boolean;
  browserLive: boolean;
  actionPending: "pause" | "cancel" | "relax" | null;
  onPause: () => void;
  onCancel: () => void;
  onRelax: () => void;
  onOpenBrowser: () => void;
}) {
  const { t } = useI18n();
  const styles = runStatusStyles(run.status);
  const isBusy =
    run.status === "waiting_approval" ||
    run.status === "waiting_takeover" ||
    (active && (run.status === "queued" || run.status === "running"));
  const progress = computeGoalProgress(run);
  const completedSteps = run.steps.filter(
    (step) => step.status === "completed",
  ).length;
  return (
    <section
      data-testid="run-status"
      data-status={run.status}
      className="animate-fade-up mt-4 rounded-2xl border border-[#eceef1] bg-[#fafafa]/80 p-3 text-[#111827] transition-colors dark:border-white/[0.08] dark:bg-white/[0.03]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
            styles.badge,
          )}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", styles.dot)} />
          {t(styles.label)}
        </span>
        <span className="text-[11px] text-zinc-500">
          {t("Run {id}", { id: run.id.slice(0, 8) })}
        </span>
        <span className="text-[11px] text-zinc-400">
          {t("{count} steps", { count: run.steps.length })}
        </span>
        {run.inputTokens + run.outputTokens > 0 ? (
          <span className="text-[11px] text-zinc-400">
            {t("{count} tokens", { count: run.inputTokens + run.outputTokens })}
          </span>
        ) : null}
        {isBusy ? (
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("Pause run")}
              data-testid="pause-run"
              disabled={actionPending !== null}
              onClick={onPause}
              className="h-7 rounded-lg border-[#e5e7eb] bg-white px-2.5 text-[11px]"
            >
              <Pause className="h-3.5 w-3.5" />
              {t("Pause")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("Cancel run")}
              data-testid="cancel-run"
              disabled={actionPending !== null}
              onClick={onCancel}
              className="h-7 rounded-lg border-[#e5e7eb] bg-white px-2.5 text-[11px]"
            >
              <Square className="h-3 w-3" />
              {t("Cancel")}
            </Button>
          </div>
        ) : null}
      </div>

      <div
        data-testid="run-layers"
        className="mt-2.5 grid grid-cols-3 gap-1.5 text-[10.5px] font-medium"
      >
        <span
          data-testid="run-layer-goal"
          className={cn(
            "flex min-w-0 items-center justify-center gap-1 rounded-lg border px-1.5 py-1",
            progress >= 100
              ? "border-emerald-200/80 bg-emerald-50/70 text-emerald-700"
              : "border-zinc-200/80 bg-white text-zinc-600",
          )}
        >
          <Gauge className="h-3 w-3 shrink-0" />
          <span className="truncate">
            {t("Goal {percent}%", { percent: progress })}
          </span>
        </span>
        <span
          data-testid="run-layer-actions"
          className={cn(
            "flex min-w-0 items-center justify-center gap-1 rounded-lg border px-1.5 py-1",
            active || isBusy
              ? "border-sky-200/80 bg-sky-50/70 text-sky-700"
              : "border-zinc-200/80 bg-white text-zinc-600",
          )}
        >
          <Terminal className="h-3 w-3 shrink-0" />
          <span className="truncate">
            {run.steps.length} {t(run.steps.length === 1 ? "action" : "actions")}
          </span>
        </span>
        <button
          type="button"
          data-testid="run-layer-browser"
          data-browser-live={browserLive ? "true" : "false"}
          onClick={onOpenBrowser}
          className={cn(
            "flex min-w-0 items-center justify-center gap-1 rounded-lg border px-1.5 py-1 transition-colors",
            browserLive
              ? "border-amber-200/80 bg-amber-50/70 text-amber-700 hover:bg-amber-100/70"
              : "border-zinc-200/80 bg-white text-zinc-600 hover:bg-zinc-50",
          )}
        >
          <Monitor className="h-3 w-3 shrink-0" />
          <span className="truncate">
            {t(browserLive ? "Browser live" : "Browser standby")}
          </span>
        </button>
      </div>

      <div
        data-testid="run-goal-progress"
        className="mt-2.5 rounded-xl border border-zinc-100 bg-white/70 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.02]"
      >
        <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
          <span>{t("Goal progress")}</span>
          <span className="ml-auto font-mono text-[10px] font-normal tracking-normal text-zinc-400">
            {t("{completed}/{total} steps · {percent}%", {
              completed: completedSteps,
              total: run.steps.length,
              percent: progress,
            })}
          </span>
        </div>
        {goal ? (
          <p
            data-testid="run-goal"
            title={goal}
            className="mt-1 truncate text-[12px] font-medium text-zinc-700"
          >
            {goal}
          </p>
        ) : null}
        <div
          role="progressbar"
          aria-label={t("Run goal progress")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="mt-1.5 h-1 overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/[0.08]"
        >
          <div
            style={{ width: `${progress}%` }}
            className={cn(
              "h-full rounded-full transition-[width,background-color] duration-700 ease-out",
              run.status === "completed"
                ? "bg-emerald-500"
                : run.status === "failed"
                  ? "bg-red-500"
                  : run.status === "paused" ||
                      run.status === "cancelled" ||
                      run.status === "waiting_approval"
                    ? "bg-amber-400"
                    : run.status === "waiting_takeover"
                      ? "bg-sky-400"
                      : "bg-zinc-800",
            )}
          />
        </div>
      </div>

      {run.error ? (
        <p
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] leading-5 text-red-700"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{translateError(run.error)}</span>
        </p>
      ) : null}

      {run.status === "budget_exceeded" ? (
        <div
          data-testid="budget-exceeded-panel"
          className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2"
        >
          <p className="min-w-0 flex-1 text-[11.5px] leading-5 text-amber-800">
            {t("Model calls are paused at a hard budget ceiling. Raise the relevant limit temporarily to continue this Run.")}
          </p>
          <Button
            type="button"
            size="sm"
            data-testid="relax-budget"
            disabled={actionPending !== null}
            onClick={onRelax}
            className="h-7 rounded-lg bg-[#111827] px-2.5 text-[11px] text-white hover:bg-black"
          >
            {actionPending === "relax" ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <Gauge className="h-3.5 w-3.5" />
            )}
            {t("Temporarily raise limits & continue")}
          </Button>
        </div>
      ) : null}

      {run.steps.length > 0 ? (
        <RunStepsPanel key={run.id} run={run} isBusy={isBusy} />
      ) : null}
    </section>
  );
}

function MessageBubble({
  message,
  sending,
  onQuickOption,
}: {
  message: ChatMessageDto;
  sending: boolean;
  onQuickOption: (sendText: string) => void;
}) {
  const { t } = useI18n();
  const isOwner = message.role === "owner";
  if (!isOwner && message.status === "failed" && message.content.length === 0) {
    return null;
  }
  const attachments = message.attachments ?? [];
  const options = message.options ?? [];
  return (
    <div
      data-testid="chat-message"
      data-role={message.role}
      data-status={message.status}
      className={cn(
        "animate-fade-up flex flex-col",
        isOwner ? "items-end" : "items-start",
      )}
    >
      {message.content ? (
        <div
          className={cn(
            isOwner
              ? "max-w-[82%] rounded-[20px] bg-[var(--accent)] px-4 py-2.5 text-[14px] leading-6 text-white shadow-[0_8px_20px_-12px_var(--accent)]"
              : "w-full max-w-[720px] rounded-2xl bg-[#F3F4F6] px-4 py-3 text-[14.5px] leading-7 text-[#111827] dark:bg-[#222325] dark:text-zinc-100",
          )}
        >
          <RichMessageContent
            content={message.content}
            streaming={message.status === "streaming"}
          />
          {attachments.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {attachments.map((attachment) => (
                <span
                  key={attachment.id}
                  data-testid="message-attachment"
                  data-workspace-path={attachment.workspacePath}
                  className={cn(
                    "inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium ring-1",
                    isOwner
                      ? "bg-white/15 text-white ring-white/20"
                      : "bg-white/70 text-zinc-600 ring-black/5 dark:bg-white/[0.06] dark:text-zinc-300",
                  )}
                >
                  <FileText className="h-3 w-3 shrink-0" />
                  <span className="truncate">{attachment.name}</span>
                  <span className="shrink-0 opacity-60">
                    {formatBytes(attachment.size)}
                  </span>
                </span>
              ))}
            </div>
          ) : null}
          {!isOwner && message.status === "failed" && message.content ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-red-600">
              <AlertCircle className="h-3 w-3" />
              {t("Response interrupted")}
            </p>
          ) : null}
        </div>
      ) : null}

      {!isOwner ? (
        <div
          data-testid="message-token-stats"
          data-input={message.inputTokens}
          data-output={message.outputTokens}
          className="mt-1.5 select-none font-mono text-[10.5px] tracking-tight text-zinc-400/90"
        >
          {formatTokenCount(message.inputTokens)} in /{" "}
          {formatTokenCount(message.outputTokens)} out
        </div>
      ) : null}

      {!isOwner && options.length > 0 ? (
        <div
          data-testid="quick-options"
          className="mt-3 flex w-full max-w-[720px] flex-col gap-2"
        >
          {options.map((option, index) => (
            <button
              key={`${option.label}-${index}`}
              type="button"
              data-testid="quick-option"
              data-send-text={option.sendText}
              disabled={sending}
              onClick={() => onQuickOption(option.sendText)}
              className="w-full rounded-xl border border-dashed border-[#d4d7dc] bg-white px-4 py-3 text-left text-[13px] leading-5 font-medium text-zinc-700 transition hover:border-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_6%,white)] active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/20 dark:bg-white/[0.03] dark:text-zinc-200 dark:hover:bg-white/[0.06]"
            >
              <span className="block">{option.label}</span>
              {option.subtitle ? (
                <span className="mt-0.5 block text-[11.5px] font-normal text-zinc-400">
                  {option.subtitle}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function MainChatView({
  ownerName,
  threadId = "main",
  pendingSend = null,
  onPendingSendConsumed,
}: MainChatViewProps) {
  const { t } = useI18n();
  const chat = useThreadChat(threadId);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [draft, setDraft] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentDto[]>(
    [],
  );
  const [uploading, setUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserModal, setBrowserModal] = useState(false);
  const [browserDismissed, setBrowserDismissed] = useState(false);
  const [previewArtifact, setPreviewArtifact] = useState<ArtifactDto | null>(
    null,
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sentPendingRef = useRef<number | null>(null);
  const displayOwner = ownerName ?? t("Owner");

  const messages = chat.state?.messages ?? [];
  const thread = chat.state?.thread ?? null;
  const isSideChat = thread ? thread.kind === "side" : threadId !== "main";
  const activeRun = chat.state?.activeRun ?? null;
  const latestRun = chat.state?.latestRun ?? null;
  const displayRun = activeRun ?? latestRun;
  const approvals = chat.state?.approvals ?? [];
  const artifacts = chat.state?.artifacts ?? [];
  const lastMessage = messages[messages.length - 1];
  const isRunning = activeRun !== null;
  const browser = chat.browser;
  const browserRelevant =
    browser !== null &&
    (browser.available ||
      browser.tabs.length > 0 ||
      browser.takeoverLocked ||
      browser.activeThreadId === threadId ||
      browser.takeoverThreadId === threadId);
  const browserBelongsToThread =
    browser !== null &&
    (browser.activeThreadId === threadId ||
      browser.takeoverThreadId === threadId ||
      browser.activeThreadId === null ||
      browser.tabs.some((tab) => tab.threadId === threadId));
  const showBrowserPanel =
    !browserDismissed &&
    (browserOpen || (browserRelevant && browserBelongsToThread));
  const displayGoal = displayRun
    ? (messages.find((message) => message.id === displayRun.triggerMessageId)
        ?.content ?? null)
    : null;

  useEffect(() => {
    if (messages.length === 0) return;
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastMessage?.content, lastMessage?.status]);

  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="main-scroll"]');
    if (!scroller) return;
    const onScroll = () => {
      const distance =
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      setShowScrollDown(distance > 260 && messages.length > 0);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [messages.length]);

  useEffect(() => {
    const onStop = () => {
      if (activeRun) void chat.stopRun(activeRun.id, "cancel");
    };
    window.addEventListener("muse-stop-streaming", onStop);
    return () => window.removeEventListener("muse-stop-streaming", onStop);
  }, [activeRun, chat]);

  useEffect(() => {
    if (!pendingSend) {
      sentPendingRef.current = null;
      return;
    }
    if (sentPendingRef.current === pendingSend.id) return;
    if (chat.loading || chat.sending || chat.connection !== "online") return;
    sentPendingRef.current = pendingSend.id;
    void chat.sendMessage(pendingSend.text).then((ok) => {
      if (ok) {
        onPendingSendConsumed?.();
      } else {
        sentPendingRef.current = null;
      }
    });
  }, [
    pendingSend,
    chat.loading,
    chat.sending,
    chat.connection,
    chat.sendMessage,
    onPendingSendConsumed,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const focusApprovalId = new URLSearchParams(window.location.search).get(
      "approval",
    );
    if (!focusApprovalId) return;
    const element = document.querySelector(
      `[data-approval-id="${focusApprovalId}"]`,
    );
    if (element instanceof HTMLElement) {
      element.setAttribute("data-focused", "true");
      element.scrollIntoView({ block: "center" });
    }
  }, [approvals.length]);

  useEffect(() => {
    const openBrowser = () => {
      setBrowserDismissed(false);
      setBrowserOpen(true);
    };
    window.addEventListener("muse-open-browser", openBrowser);
    return () => window.removeEventListener("muse-open-browser", openBrowser);
  }, []);

  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    setAttachmentError(null);
    try {
      for (const file of files) {
        const response = await api.uploadAttachment(threadId, file);
        setPendingAttachments((current) => [
          ...current,
          response.attachment,
        ]);
      }
    } catch (caught) {
      setAttachmentError(
        caught instanceof Error
          ? translateError(caught.message)
          : t("Unable to upload attachment"),
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSuggestion = (prompt: string) => {
    setDraft(prompt);
    textareaRef.current?.focus();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim() || chat.sending || uploading) return;
    const content = draft;
    const attachmentsToSend = pendingAttachments;
    setDraft("");
    setPendingAttachments([]);
    setAttachmentError(null);
    const ok = await chat.sendMessage(
      content,
      attachmentsToSend.map((attachment) => attachment.id),
    );
    if (!ok) {
      setDraft(content);
      setPendingAttachments(attachmentsToSend);
    }
  };

  const handleQuickOption = (sendText: string) => {
    if (chat.sending || chat.connection !== "online") return;
    void chat.sendMessage(sendText);
  };

  const connectionLabel =
    chat.connection === "online"
      ? "Live"
      : chat.connection === "connecting"
        ? "Connecting…"
        : "Reconnecting…";

  return (
    <div className="relative flex min-h-full bg-white dark:bg-[#0b0b0c]">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="mx-auto flex w-full max-w-[820px] flex-1 flex-col px-6 pb-4 pt-20 sm:px-10 sm:pt-24">
          <span
            data-testid="connection-status"
            data-state={chat.connection}
            aria-label={connectionLabel}
            className={cn(
              "sr-only",
              chat.connection === "online" ? "text-emerald-500" : "text-amber-500",
            )}
          >
            {t(connectionLabel)}
          </span>

          {messages.length === 0 && !chat.loading ? (
            <>
              <section className="animate-fade-up mt-6">
                <p className="text-[12px] font-medium uppercase tracking-[0.16em] text-zinc-400">
                  {t(isSideChat ? "Side Chat" : "Main Chat")}
                </p>
                <h1 className="mt-2 text-[30px] font-semibold leading-[1.15] tracking-[-0.035em] text-[#111827] sm:text-[38px] dark:text-white">
                  {t(greetingForNow())}，{displayOwner}
                </h1>
                <p className="mt-4 max-w-2xl text-[14.5px] leading-7 text-zinc-500 dark:text-zinc-400">
                  {t(
                    isSideChat
                      ? "This Side Chat keeps one topic focused while sharing your global Memory with Main Chat and every other Thread."
                      : "This is your continuous thread with Muse. Delegate research, files, browser work and follow-ups — your Memory follows you across every conversation.",
                  )}
                </p>
              </section>

              <section
                aria-label={t("Example requests")}
                className="mt-8 grid gap-3 sm:grid-cols-3"
              >
                {SUGGESTIONS.map((suggestion, index) => {
                  const Icon = suggestion.icon;
                  return (
                    <button
                      key={suggestion.title}
                      type="button"
                      onClick={() => handleSuggestion(t(suggestion.prompt))}
                      style={{ animationDelay: `${90 + index * 70}ms` }}
                      className="animate-fade-up group rounded-2xl border border-transparent bg-[#F3F4F6] p-4 text-left transition hover:-translate-y-0.5 hover:bg-[#EEF0F3] dark:bg-white/[0.06] dark:hover:bg-white/[0.09]"
                    >
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white text-zinc-600 transition group-hover:bg-[#111827] group-hover:text-white dark:bg-white/[0.1] dark:text-zinc-200">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="mt-3 block text-[13px] font-semibold text-[#111827] dark:text-zinc-100">
                        {t(suggestion.title)}
                      </span>
                      <span className="mt-1 block text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
                        {t(suggestion.prompt)}
                      </span>
                    </button>
                  );
                })}
              </section>
            </>
          ) : null}

          {chat.loading && messages.length === 0 ? (
            <div className="mt-10 flex items-center gap-2 text-sm text-zinc-400">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700" />
              {t(
                isSideChat
                  ? "Restoring your Side Chat…"
                  : "Restoring your Main Chat…",
              )}
            </div>
          ) : null}

          {displayRun ? (
            <RunStatusCard
              run={displayRun}
              goal={displayGoal}
              active={activeRun !== null}
              browserLive={showBrowserPanel}
              actionPending={chat.actionPending}
              onPause={() => void chat.stopRun(displayRun.id, "pause")}
              onCancel={() => void chat.stopRun(displayRun.id, "cancel")}
              onRelax={() => void chat.relaxRunBudget(displayRun.id)}
              onOpenBrowser={() => {
                setBrowserDismissed(false);
                setBrowserOpen(true);
              }}
            />
          ) : null}

          {messages.length > 0 ? (
            <div
              data-testid="chat-messages"
              className="mt-7 flex flex-col gap-5 pb-4"
            >
              {messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  sending={chat.sending}
                  onQuickOption={handleQuickOption}
                />
              ))}
              {artifacts.length > 0 ? (
                <div
                  data-testid="chat-artifacts"
                  className="flex flex-col gap-2"
                >
                  {artifacts.map((artifact) => (
                    <ArtifactCard
                      key={artifact.id}
                      artifact={artifact}
                      testId="chat-artifact-card"
                      onOpen={() => setPreviewArtifact(artifact)}
                    />
                  ))}
                </div>
              ) : null}
              {isRunning &&
              (lastMessage?.role !== "assistant" ||
                lastMessage.status !== "streaming") ? (
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700" />
                  {t("Muse is thinking…")}
                </div>
              ) : null}
              <div ref={bottomRef} className="scroll-mb-36" />
            </div>
          ) : null}

          {approvals.length > 0 ? (
            <div
              data-testid="approval-cards"
              className="mt-4 flex flex-col gap-3 pb-2"
            >
              {approvals.map((approval) => (
                <ApprovalCard
                  key={approval.id}
                  approval={approval}
                  pending={chat.approvalPendingId === approval.id}
                  onDecide={chat.decideApproval}
                />
              ))}
            </div>
          ) : null}

          <div className="sticky bottom-0 z-10 mt-auto bg-gradient-to-t from-white via-white/95 to-transparent pb-3 pt-6 dark:from-[#121212] dark:via-[#121212]/95">
            {showScrollDown ? (
              <button
                type="button"
                data-testid="scroll-to-bottom"
                onClick={() => {
                  bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                  setShowScrollDown(false);
                }}
                className="absolute -top-2 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-white px-3.5 py-1.5 text-[11.5px] font-medium text-[var(--accent)] shadow-[0_8px_24px_-12px_rgba(17,24,39,0.35)] ring-1 ring-black/[0.06] dark:bg-zinc-900"
              >
                {t("View more")}
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <form
              onSubmit={handleSubmit}
              data-testid="chat-composer-form"
              data-dragging={dragActive ? "true" : "false"}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
                setDragActive(true);
              }}
              onDragLeave={(event) => {
                if (
                  event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                ) {
                  return;
                }
                setDragActive(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragActive(false);
                const files = Array.from(event.dataTransfer?.files ?? []);
                void uploadFiles(files);
              }}
              className={cn(
                "rounded-[28px] border border-transparent bg-[#f3f4f6] p-1.5 transition focus-within:border-[#dfe2e6] focus-within:bg-white focus-within:shadow-[0_12px_34px_-20px_rgba(17,24,39,0.28)] dark:bg-white/[0.06] dark:focus-within:bg-zinc-900",
                dragActive &&
                  "border-[#111827]/40 bg-white ring-4 ring-zinc-900/5",
              )}
            >
              <input
                ref={fileInputRef}
                data-testid="attachment-input"
                type="file"
                multiple
                className="sr-only"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  void uploadFiles(files);
                }}
              />
              {pendingAttachments.length > 0 || uploading ? (
                <div
                  data-testid="pending-attachments"
                  className="flex flex-wrap items-center gap-1.5 px-3 pb-1 pt-1.5"
                >
                  {pendingAttachments.map((attachment) => (
                    <span
                      key={attachment.id}
                      data-testid="pending-attachment"
                      data-attachment-id={attachment.id}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-[#e5e7eb] bg-white px-2.5 py-1 text-[11.5px] text-zinc-600 shadow-sm"
                    >
                      <Paperclip className="h-3 w-3 shrink-0" />
                      <span className="truncate">{attachment.name}</span>
                      <span className="shrink-0 opacity-60">
                        {formatBytes(attachment.size)}
                      </span>
                      <button
                        type="button"
                        data-testid="remove-attachment"
                        aria-label={t("Remove {name}", { name: attachment.name })}
                        onClick={() =>
                          setPendingAttachments((current) =>
                            current.filter((item) => item.id !== attachment.id),
                          )
                        }
                        className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-200 hover:text-zinc-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  {uploading ? (
                    <span
                      data-testid="attachment-uploading"
                      className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400"
                    >
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700" />
                      {t("Uploading…")}
                    </span>
                  ) : null}
                </div>
              ) : null}
              <div className="flex items-end gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("Attach files")}
                  title={t("Attach files")}
                  data-testid="attach-files"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="h-9 w-9 shrink-0 rounded-full text-zinc-500 hover:bg-white hover:text-zinc-900 dark:hover:bg-white/10"
                >
                  <Plus className="h-[18px] w-[18px]" strokeWidth={2} />
                </Button>
                <label htmlFor={`thread-composer-${threadId}`} className="sr-only">
                  {t("Message Muse")}
                </label>
                <textarea
                  id={`thread-composer-${threadId}`}
                  data-testid="chat-composer"
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  disabled={chat.sending}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder={
                    isRunning
                      ? t("Send a message to steer the running Run…")
                      : t("Message")
                  }
                  onFocus={() =>
                    window.dispatchEvent(
                      new CustomEvent("muse-composer-focus", {
                        detail: { focused: true },
                      }),
                    )
                  }
                  onBlur={() =>
                    window.dispatchEvent(
                      new CustomEvent("muse-composer-focus", {
                        detail: { focused: false },
                      }),
                    )
                  }
                  className="muse-scrollbar block max-h-32 min-h-[36px] w-full flex-1 resize-none bg-transparent px-1 py-2 text-[14px] leading-5 text-[#111827] outline-none placeholder:text-zinc-400 disabled:opacity-70 dark:text-zinc-100"
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label={t("Send message")}
                  data-testid="send-message"
                  disabled={!draft.trim() || chat.sending || uploading}
                  className="h-9 w-9 shrink-0 rounded-full bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:bg-[#d8dbe0] disabled:text-white dark:disabled:bg-white/15"
                >
                  {chat.sending ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  ) : draft.trim() ? (
                    <ArrowUp className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </form>

            {attachmentError ? (
              <p
                role="alert"
                data-testid="attachment-error"
                className="mt-2.5 flex items-start justify-center gap-2 rounded-xl border border-red-200/80 bg-red-50/90 px-3.5 py-2 text-center text-xs text-red-700"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {attachmentError}
              </p>
            ) : null}

            {chat.error ? (
              <p
                role="alert"
                data-testid="chat-error"
                className="mt-2.5 flex items-start justify-center gap-2 rounded-xl border border-red-200/80 bg-red-50/90 px-3.5 py-2 text-center text-xs text-red-700"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {translateError(chat.error)}
              </p>
            ) : (
              <div className="mt-2 flex items-center justify-between gap-3 px-2 text-[10.5px] text-zinc-400">
                <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                  <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-500" />
                  <span className="truncate">
                    {isRunning
                      ? t("Running — new messages steer the next reasoning step")
                      : dragActive
                        ? t("Drop files to upload into the Sandbox workspace")
                        : t("Sandboxed execution · Sentinel governed")}
                  </span>
                </span>
                {messages.length === 0 ? (
                  <span className="hidden items-center gap-1 truncate sm:inline-flex">
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                    {t("History and Run state restore after reload.")}
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>

      {showBrowserPanel ? (
        <LiveBrowserPanel
          browser={browser}
          modal={browserModal}
          actionPending={chat.browserActionPending}
          error={chat.error}
          onToggleModal={() => setBrowserModal((value) => !value)}
          onClose={() => {
            setBrowserOpen(false);
            setBrowserModal(false);
            setBrowserDismissed(true);
          }}
          onTakeover={chat.takeoverBrowser}
          onRelease={chat.releaseBrowser}
        />
      ) : null}
      {previewArtifact ? (
        <ArtifactPreviewModal
          artifact={previewArtifact}
          onClose={() => setPreviewArtifact(null)}
        />
      ) : null}
    </div>
  );
}
