import type {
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
