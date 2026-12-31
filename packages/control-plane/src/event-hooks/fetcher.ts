import {
  EVENT_HOOK_FETCH_TOOL_NAME,
  EVENT_HOOK_POLICY_DOMAIN,
  type EventHookMethod,
} from "@muse/shared";
import { AppError } from "../errors.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  assertPublicHttpUrl,
  assertPublicHttpUrlSyntax,
  SsrfBlockedError,
} from "../web/ssrf.js";
import {
  MAX_FETCH_BYTES,
  MAX_FETCH_REDIRECTS,
  readBoundedText,
} from "../web/web-fetch-client.js";

const DEFAULT_HOOK_FETCH_TIMEOUT_MS = 15_000;

const BLOCKED_CUSTOM_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "proxy-authorization",
  "upgrade",
]);

const CROSS_ORIGIN_SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-api-key",
]);

export function assertValidHookUrlSyntax(rawUrl: string): URL {
  try {
    return assertPublicHttpUrlSyntax(rawUrl.trim());
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      throw new AppError(400, "SSRF_BLOCKED", error.message);
    }
    throw new AppError(400, "INVALID_URL", "Event Hook URL must be valid");
  }
}

export interface EventHookFetchOptions {
  hookId: string;
  hookSourceName: string;
  url: string;
  method: EventHookMethod;
  headers: Record<string, string> | null;
  body: string | null;
  sentinel: SentinelService;
  fetchFn: typeof fetch;
  threadId: string;
  runId: string | null;
  recordAudit?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface EventHookFetchResult {
  status: number;
  finalUrl: string;
  contentType: string;
  body: string;
}

function buildRequestHeaders(
  custom: Record<string, string> | null,
): Record<string, string> {
  const lowerMap = new Map<string, { name: string; value: string }>([
    [
      "accept",
      {
        name: "accept",
        value:
          "application/json, application/rss+xml, application/atom+xml, application/xml, text/html, text/plain;q=0.9, */*;q=0.8",
      },
    ],
    ["user-agent", { name: "user-agent", value: "MuseLocal/0.1 event_hook" }],
  ]);
  if (custom) {
    for (const [key, value] of Object.entries(custom)) {
      const trimmedName = key.trim();
      const lower = trimmedName.toLowerCase();
      if (!lower || BLOCKED_CUSTOM_HEADERS.has(lower)) continue;
      lowerMap.set(lower, { name: trimmedName, value });
    }
  }
  const out: Record<string, string> = {};
  for (const entry of lowerMap.values()) {
    out[entry.name] = entry.value;
  }
  return out;
}

function stripCrossOriginHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (CROSS_ORIGIN_SENSITIVE_HEADERS.has(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out;
}

function combineFetchSignal(
  parent: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return parent ? AbortSignal.any([parent, timeoutSignal]) : timeoutSignal;
}

export async function fetchEventHookEndpoint(
  options: EventHookFetchOptions,
): Promise<EventHookFetchResult> {
  let currentUrl: URL;
  try {
    currentUrl = await assertPublicHttpUrl(options.url.trim());
  } catch (error) {
    throw new Error(
      error instanceof SsrfBlockedError
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error),
    );
  }

  let headers = buildRequestHeaders(options.headers);
  const initialOrigin = currentUrl.origin;
  let method: EventHookMethod = options.method;
  let requestBody = method === "POST" ? options.body ?? undefined : undefined;
  const timeoutMs = options.timeoutMs ?? DEFAULT_HOOK_FETCH_TIMEOUT_MS;
  let response: Response | null = null;

  for (let redirect = 0; redirect <= MAX_FETCH_REDIRECTS; redirect += 1) {
    const signal = combineFetchSignal(options.signal, timeoutMs);
    response = await options.fetchFn(currentUrl.toString(), {
      method,
      redirect: "manual",
      signal,
      headers,
      ...(requestBody !== undefined ? { body: requestBody } : {}),
    });
    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get("location")
    ) {
      const location = response.headers.get("location")!;
      void response.body?.cancel().catch(() => undefined);
      if (redirect >= MAX_FETCH_REDIRECTS) {
        throw new Error(`Too many redirects (limit ${MAX_FETCH_REDIRECTS})`);
      }
      const next = new URL(location, currentUrl);
      currentUrl = await assertPublicHttpUrl(next.toString());
      if (currentUrl.origin !== initialOrigin) {
        headers = stripCrossOriginHeaders(headers);
      }
      if (
        (response.status === 301 ||
          response.status === 302 ||
          response.status === 303) &&
        method === "POST"
      ) {
        method = "GET";
        requestBody = undefined;
      }
      const redirectAction: SentinelAction = {
        kind: "http",
        target: currentUrl.hostname,
        method,
        path: `${currentUrl.pathname}${currentUrl.search}`,
        params: {
          url: currentUrl.toString(),
          operation: "event_hook",
          policyDomain: EVENT_HOOK_POLICY_DOMAIN,
          hookId: options.hookId,
          eventHookId: options.hookId,
          eventHookName: options.hookSourceName,
          redirectFrom: options.url,
        },
        access: method === "POST" ? "write" : "read",
        client: "hook",
      };
      const decision = options.sentinel.evaluate(redirectAction, {
        runId: options.runId,
      });
      if (options.recordAudit !== false) {
        options.sentinel.audit.append(redirectAction, decision, {
          threadId: options.threadId,
          runId: options.runId,
          toolCallId: null,
          toolName: EVENT_HOOK_FETCH_TOOL_NAME,
          approvalId: null,
        });
      }
      if (decision.effect !== "allow") {
        throw new Error(`EVENT_HOOK_REDIRECT_BLOCKED: ${decision.reason}`);
      }
      continue;
    }
    break;
  }

  if (!response) {
    throw new Error("EVENT_HOOK_FETCH_FAILED: No response received");
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error(
      `EVENT_HOOK_FETCH_FAILED: HTTP ${response.status} from ${currentUrl.hostname}`,
    );
  }
  const body =
    method === "HEAD" ? "" : await readBoundedText(response, MAX_FETCH_BYTES);
  const contentType =
    response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ??
    "application/octet-stream";
  return {
    status: response.status,
    finalUrl: currentUrl.toString(),
    contentType,
    body,
  };
}
