import {
  MODEL_STATUS_PHRASE,
  isConciseActivityTitle,
  normalizeActivitySummaryText,
  normalizeActivityTitleText,
  toolStatusPhrase,
} from "@muse/shared";
import type {
  ActiveRunSummary,
  RunStatus,
  RunStepDetailDto,
  RunStepDto,
  SubagentDto,
} from "@muse/shared";

/** Mirrors the Control Plane's concise Chinese live status phrases. */
export function statusPhraseForToolName(toolName: string | null | undefined): string {
  return toolStatusPhrase(toolName ?? "");
}

export function statusPhraseForStep(step: RunStepDto): string | null {
  if (step.status !== "running") return null;
  if (step.kind === "model") return MODEL_STATUS_PHRASE;
  if (step.kind === "tool") return statusPhraseForToolName(step.toolName);
  if (step.kind === "steering") return "正在接收主人纠偏…";
  return null;
}

export function isLocalizedStepDetail(
  detail: string | null | undefined,
): boolean {
  const text = detail?.trim();
  if (!text) return false;
  return /[\u3400-\u9fff]/u.test(text) && !/^[a-z0-9_]+\s/i.test(text);
}

export function stepDisplayTitle(
  step: Pick<RunStepDetailDto, "kind" | "toolName" | "detail">,
  t: (key: string) => string,
): string {
  if (step.kind === "steering") return t("Steering");
  if (step.kind === "tool") {
    if (isLocalizedStepDetail(step.detail) && step.detail) {
      return step.detail.trim();
    }
    return t(step.toolName ?? "Tool call");
  }
  return t("Reasoning");
}

export function statusPhraseForSubagent(subagent: SubagentDto): string | null {
  if (subagent.statusPhrase?.trim()) return subagent.statusPhrase.trim();
  if (subagent.status !== "running") return null;
  return `${subagent.label}：正在处理…`;
}

export function activeRunLabel(
  status: RunStatus,
  t: (s: string) => string,
): string {
  switch (status) {
    case "queued":
      return t("Queued");
    case "running":
      return t("Running");
    case "waiting_approval":
      return t("Waiting approval");
    case "waiting_takeover":
      return t("Waiting takeover");
    case "budget_exceeded":
      return t("Budget exceeded");
    case "paused":
      return t("Paused");
    case "completed":
      return t("Completed");
    case "failed":
      return t("Failed");
    case "cancelled":
      return t("Cancelled");
  }
}

export function activeRunPhrase(run: ActiveRunSummary): string {
  const phrase = run.statusPhrase?.trim();
  if (phrase) return phrase;
  switch (run.status) {
    case "queued":
      return "排队中…";
    case "waiting_takeover":
      return "等待主人接管…";
    case "waiting_approval":
      return "等待主人审批…";
    default:
      return "正在执行…";
  }
}

/** Keeps legacy long titles from leaking raw truncated prompts into the UI. */
export function displayActivityTitle(
  title: string | null | undefined,
  fallback: string,
): string {
  const candidate = title?.trim() ?? "";
  if (isConciseActivityTitle(candidate)) return candidate;
  return normalizeActivityTitleText(candidate, fallback);
}

/** Collapses historical or realtime summary fallbacks into one concise line. */
export function displayActivitySummary(
  ...candidates: Array<string | null | undefined>
): string | null {
  for (const candidate of candidates) {
    const clean = normalizeActivitySummaryText(candidate);
    if (clean) return clean;
  }
  return null;
}
