import {
  ToolExecutionError,
  type AgentToolContext,
} from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import { htmlToMarkdown } from "./html.js";
import { SearchProviderError } from "./providers.js";
import { assertPublicHttpUrl, SsrfBlockedError } from "./ssrf.js";

export const MAX_FETCH_BYTES = 2_000_000;
export const MAX_FETCH_REDIRECTS = 5;

export interface WebFetchClientOptions {
  url: string;
  sentinel: SentinelService;
  fetchFn: typeof fetch;
  context: AgentToolContext;
  toolName: string;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface WebFetchPageResult {
  url: string;
  finalUrl: string;
  title: string | null;
  markdown: string;
  content: string;
  text: string;
  contentType: string;
  status: number;
  summary: string;
}

export function formatWebToolError(error: unknown): string {
  if (error instanceof SearchProviderError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof SsrfBlockedError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

export async function readBoundedText(
  response: Response,
  maxBytes: number,
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.length > maxBytes ? text.slice(0, maxBytes) : text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let reachedDone = false;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) {
        reachedDone = true;
        break;
      }
      if (!value || value.byteLength === 0) continue;
      const remaining = maxBytes - total;
      const slice =
        value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (slice.byteLength < value.byteLength || total >= maxBytes) {
        break;
      }
    }
    if (!reachedDone) {
      await reader.cancel().catch(() => undefined);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

export async function fetchSanitizedWebPage(
  options: WebFetchClientOptions,
): Promise<WebFetchPageResult> {
  const rawUrl = options.url.trim();
  const maxBytes = options.maxBytes ?? MAX_FETCH_BYTES;
  const maxRedirects = options.maxRedirects ?? MAX_FETCH_REDIRECTS;
  let currentUrl: URL;
  try {
    currentUrl = await assertPublicHttpUrl(rawUrl);
  } catch (error) {
    throw new ToolExecutionError(formatWebToolError(error));
  }
  let response: Response | null = null;
  try {
    for (let redirect = 0; redirect <= maxRedirects; redirect += 1) {
      response = await options.fetchFn(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        signal: options.context.signal,
        headers: {
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
          "user-agent": "MuseLocal/0.1 web_fetch",
        },
      });
      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get("location")
      ) {
        const location = response.headers.get("location")!;
        void response.body?.cancel().catch(() => undefined);
        if (redirect >= maxRedirects) {
          throw new ToolExecutionError(
            `WEB_FETCH_FAILED: Too many redirects (limit ${maxRedirects})`,
          );
        }
        const next = new URL(location, currentUrl);
        currentUrl = await assertPublicHttpUrl(next.toString());
        const redirectAction: SentinelAction = {
          kind: "http",
          target: currentUrl.hostname,
          method: "GET",
          path: `${currentUrl.pathname}${currentUrl.search}`,
          params: {
            url: currentUrl.toString(),
            operation: "web_fetch",
            redirectFrom: rawUrl,
          },
          access: "read",
        };
        const decision = options.sentinel.evaluate(redirectAction, {
          runId: options.context.runId,
        });
        options.sentinel.audit.append(redirectAction, decision, {
          threadId: options.context.threadId,
          runId: options.context.runId,
          toolCallId: options.context.toolCallId,
          toolName: options.toolName,
          approvalId: null,
        });
        if (decision.effect !== "allow") {
          throw new ToolExecutionError(
            `WEB_FETCH_REDIRECT_BLOCKED: ${decision.reason}`,
          );
        }
        continue;
      }
      break;
    }
  } catch (error) {
    if (error instanceof ToolExecutionError) throw error;
    if (error instanceof SsrfBlockedError) {
      throw new ToolExecutionError(error.message);
    }
    throw new ToolExecutionError(
      `WEB_FETCH_FAILED: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  if (!response) {
    throw new ToolExecutionError("WEB_FETCH_FAILED: No response received");
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new ToolExecutionError(
      `WEB_FETCH_FAILED: HTTP ${response.status} from ${currentUrl.hostname}`,
    );
  }
  const body = await readBoundedText(response, maxBytes);
  const contentType =
    response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ??
    "text/html";
  const looksHtml =
    contentType.includes("html") ||
    contentType.includes("xml") ||
    /^\s*<!doctype html/i.test(body) ||
    /^\s*<html/i.test(body);
  if (looksHtml) {
    const extracted = htmlToMarkdown(body);
    return {
      url: rawUrl,
      finalUrl: currentUrl.toString(),
      title: extracted.title,
      markdown: extracted.markdown,
      content: extracted.markdown,
      text: extracted.text,
      contentType,
      status: response.status,
      summary: `读取网页：${extracted.title ?? currentUrl.toString()}`,
    };
  }
  const text = body.trim();
  return {
    url: rawUrl,
    finalUrl: currentUrl.toString(),
    title: null,
    markdown: text,
    content: text,
    text,
    contentType,
    status: response.status,
    summary: `读取网页：${rawUrl}`,
  };
}
