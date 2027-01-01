import type { ApprovalDto } from "@muse/shared";
import type { SentinelAction, SentinelClientKind } from "./policy.js";
import {
  REDACTED_PLACEHOLDER,
  STANDIN_TOKEN_PLACEHOLDER,
  isRedactedAuditPlaceholder,
} from "./proxy-audit-sanitize.js";
import type { EffectiveProxyRequest } from "./proxy-forwarder.js";
import { toHeaderMapRecord, type HeaderMap } from "./proxy-headers.js";
import {
  proxyApprovalParamsSchema,
  type ProxyApprovalParams,
} from "./proxy-params.js";

export function buildProxyApprovalParams(input: {
  url: URL;
  method: string;
  headers: HeaderMap;
  body: Buffer;
  client: SentinelClientKind;
  passthrough?: boolean;
}): ProxyApprovalParams {
  return {
    url: input.url.toString(),
    method: input.method.toUpperCase(),
    headers: input.headers,
    ...(input.body.length > 0 ? { body: input.body.toString("utf8") } : {}),
    client:
      input.client === "browser" || input.client === "script"
        ? input.client
        : undefined,
    ...(input.passthrough ? { passthrough: true } : {}),
  };
}

function toLowerHeaderLookup(raw: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return map;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      map.set(key.toLowerCase(), value);
    }
  }
  return map;
}

function restoreRedactedEditedParams(
  approvalParams: ProxyApprovalParams,
  decided: ApprovalDto,
): Record<string, unknown> {
  const edited: Record<string, unknown> = { ...(decided.editedParams ?? {}) };
  const stored = decided.params ?? {};

  if (
    typeof edited.url === "string" &&
    typeof stored.url === "string" &&
    edited.url === stored.url
  ) {
    edited.url = approvalParams.url;
  }
  if (
    typeof edited.body === "string" &&
    typeof stored.body === "string" &&
    edited.body === stored.body &&
    approvalParams.body !== undefined
  ) {
    edited.body = approvalParams.body;
  }
  if (
    edited.headers &&
    typeof edited.headers === "object" &&
    !Array.isArray(edited.headers)
  ) {
    const origHeaders = toLowerHeaderLookup(approvalParams.headers);
    const storedHeaders = toLowerHeaderLookup(stored.headers);
    const restoredHeaders: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(edited.headers)) {
      if (typeof value !== "string") {
        restoredHeaders[key] = value;
        continue;
      }
      const lower = key.toLowerCase();
      const origValue = origHeaders.get(lower);
      const storedValue = storedHeaders.get(lower);
      const unchangedSanitized =
        storedValue !== undefined &&
        value === storedValue &&
        (value.includes(STANDIN_TOKEN_PLACEHOLDER) ||
          value.includes(REDACTED_PLACEHOLDER) ||
          value.endsWith("…"));
      if (
        origValue !== undefined &&
        (isRedactedAuditPlaceholder(value) || unchangedSanitized)
      ) {
        restoredHeaders[key] = origValue;
      } else {
        restoredHeaders[key] = value;
      }
    }
    edited.headers = restoredHeaders;
  }
  if (edited.client === "unknown") {
    delete edited.client;
  }
  return edited;
}

export function resolveEditedProxyRequest(
  original: EffectiveProxyRequest,
  approvalParams: ProxyApprovalParams,
  decided: ApprovalDto,
): { ok: true; request: EffectiveProxyRequest } | { ok: false; message: string } {
  if (decided.status !== "edited" || !decided.editedParams) {
    return { ok: true, request: original };
  }
  const merged: Record<string, unknown> = {
    ...approvalParams,
    ...restoreRedactedEditedParams(approvalParams, decided),
  };
  const parsed = proxyApprovalParamsSchema.safeParse(merged);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Invalid edited request parameters",
    };
  }
  let url: URL;
  try {
    url = new URL(parsed.data.url);
  } catch {
    return { ok: false, message: "Edited request URL is invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, message: "Edited request URL must use http or https" };
  }
  return {
    ok: true,
    request: {
      url,
      method: parsed.data.method.toUpperCase(),
      headers: toHeaderMapRecord(parsed.data.headers ?? {}),
      body:
        parsed.data.body !== undefined
          ? Buffer.from(parsed.data.body, "utf8")
          : Buffer.alloc(0),
      client: parsed.data.client ?? original.client,
    },
  };
}

export function actionPayloadIdentity(action: SentinelAction): {
  url: string;
  body: string;
} {
  const url = typeof action.params?.url === "string" ? action.params.url : "";
  const body = typeof action.params?.body === "string" ? action.params.body : "";
  return { url, body };
}

export function proxyApprovalCoalesceKey(
  runId: string | null,
  action: SentinelAction,
): string {
  return JSON.stringify([
    runId ?? "global",
    action.kind,
    action.target.toLowerCase(),
    action.method.toUpperCase(),
    action.path ?? "/",
  ]);
}
