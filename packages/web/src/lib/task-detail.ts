import type {
  RunDetailResponse,
  RunStatus,
  RunStepDetailDto,
  StepIconKind,
} from "@muse/shared";
import {
  Circle,
  FileText,
  Globe,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { localeCode } from "./i18n";

export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export function iconForStep(kind: StepIconKind, toolName: string | null) {
  if (kind === "search") return Search;
  if (kind === "browser") return Globe;
  if (kind === "file" || kind === "artifact") return FileText;
  if (kind === "terminal" || kind === "tool") return toolName ? Wrench : Terminal;
  if (kind === "subagent") return Sparkles;
  if (kind === "approval") return ShieldCheck;
  if (kind === "model" || kind === "options") return Sparkles;
  return Circle;
}

export type StatusTone = "accent" | "success" | "danger" | "neutral" | "warning";

export function statusPill(status: RunStatus): { label: string; tone: StatusTone } {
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

export function stepStatusLabel(status: RunStepDetailDto["status"]): string {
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

export function fallbackRunSummaryKey(status: RunStatus): string {
  switch (status) {
    case "completed":
      return "This Run finished successfully.";
    case "failed":
      return "This Run failed before completing.";
    case "cancelled":
      return "This Run was cancelled.";
    case "paused":
      return "This Run is paused.";
    case "budget_exceeded":
      return "This Run paused because a budget limit was reached.";
    case "waiting_approval":
      return "This Run is waiting for your approval.";
    case "waiting_takeover":
      return "This Run is waiting for manual browser takeover.";
    case "queued":
    case "running":
      return "This Run is still in progress.";
  }
}

export function hasBrowserStep(detail: RunDetailResponse): boolean {
  if (
    detail.mainSteps.some(
      (step) => step.iconKind === "browser" || step.browserSnapshot !== null,
    )
  ) {
    return true;
  }
  return detail.subagents.some((agent) =>
    agent.steps.some(
      (step) => step.iconKind === "browser" || step.browserSnapshot !== null,
    ),
  );
}

/**
 * Decides whether TaskDetailSummary should render the Live Browser block.
 * Prevents unrelated completed/failed non-browser Runs from displaying an
 * empty "Live Browser unavailable" card or leaking another Run's active session.
 */
export function shouldShowSummaryBrowser(detail: RunDetailResponse): boolean {
  const browser = detail.browser;
  if (!browser) return false;
  const runTabsMatch = Boolean(
    browser.tabs?.some((tab) => tab.runId === detail.runId),
  );
  if (
    browser.activeRunId === detail.runId ||
    browser.takeoverRunId === detail.runId ||
    runTabsMatch ||
    hasBrowserStep(detail)
  ) {
    return true;
  }
  const isActiveRun =
    detail.status === "running" || detail.status === "waiting_takeover";
  if (!isActiveRun) return false;
  const ownedByOtherRun =
    (browser.activeRunId !== null && browser.activeRunId !== detail.runId) ||
    (browser.takeoverRunId !== null && browser.takeoverRunId !== detail.runId);
  if (ownedByOtherRun) return false;
  const sameThread =
    browser.activeThreadId === detail.threadId ||
    browser.takeoverThreadId === detail.threadId;
  if (!sameThread) return false;
  return (
    browser.available ||
    Boolean(browser.url?.trim() || browser.title?.trim())
  );
}
