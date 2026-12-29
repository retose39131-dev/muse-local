import { AppError } from "../errors.js";
import { SandboxRpcError } from "../sandbox/client.js";
import {
  detectPromptInjection,
  wrapUntrustedToolOutput,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";

export interface TakeoverPageSnapshot {
  url: string;
  title: string;
  text: string;
}

export interface TakeoverSyncPayload {
  content: string;
  summary: string;
  injectionDetection: PromptInjectionDetection;
}

export interface TakeoverActivation {
  threadId: string | null;
  runId: string | null;
}

export function mapBrowserRpcError(error: unknown): AppError {
  if (error instanceof SandboxRpcError) {
    const status =
      error.code === "BROWSER_NOT_RUNNING" ||
      error.code === "BROWSER_TAKEOVER_LOCKED"
        ? 409
        : error.status === 404 || error.status === 400 || error.status === 409
          ? error.status
          : 503;
    return new AppError(status, error.code, error.message);
  }
  return new AppError(
    503,
    "BROWSER_UNAVAILABLE",
    error instanceof Error ? error.message : String(error),
  );
}

export function formatTakeoverHandbackContent(
  page: TakeoverPageSnapshot | null,
): string {
  return page
    ? [
        "Owner completed manual browser Takeover and handed control back to Muse.",
        `Current URL: ${page.url}`,
        `Current title: ${page.title || "(untitled)"}`,
        "Latest page text snapshot:",
        page.text,
      ].join("\n")
    : "Owner completed manual browser Takeover and handed control back to Muse. No active page snapshot was available.";
}

export function buildTakeoverSyncPayload(
  page: TakeoverPageSnapshot | null,
): TakeoverSyncPayload {
  const content = formatTakeoverHandbackContent(page);
  const injectionDetection = detectPromptInjection(content);
  return {
    content: wrapUntrustedToolOutput({
      toolName: "browser_takeover_sync",
      content,
      detection: injectionDetection,
    }),
    summary: page ? `${page.url} — ${page.title}` : "(no page)",
    injectionDetection,
  };
}

export function toTakeoverPageSnapshot(
  page: TakeoverPageSnapshot | null,
): TakeoverPageSnapshot | null {
  return page ? { url: page.url, title: page.title, text: page.text } : null;
}
