import {
  formatSentinelReason,
  type AuditSource,
  type BrowserPermissionKey,
  type PolicyEffect,
  type SentinelReasonCode,
  type SentinelReasonParams,
} from "@muse/shared";
import type { NormalizedAction } from "./policy-matching.js";

export interface PolicyDecision {
  effect: PolicyEffect;
  source: AuditSource;
  policyId: string | null;
  policyName: string | null;
  reason: string;
  reasonCode: SentinelReasonCode;
  reasonParams?: SentinelReasonParams;
}

export interface EvaluatePolicyOptions {
  connectorDefaultEffect?: (
    connector: string,
    access: "read" | "write",
  ) => PolicyEffect | null;
  connectorPreset?: "partial" | "always";
  networkPreset?: "partial" | "always";
  browserPermission?: (key: BrowserPermissionKey) => PolicyEffect | null;
  runTainted?: boolean;
  runTaintSources?: readonly string[];
}

export function createDefaultDecision(
  effect: PolicyEffect,
  reasonCode: SentinelReasonCode,
  reasonParams?: SentinelReasonParams,
): PolicyDecision {
  return {
    effect,
    source: "default",
    policyId: null,
    policyName: null,
    reason: formatSentinelReason(reasonCode, reasonParams),
    reasonCode,
    ...(reasonParams !== undefined ? { reasonParams } : {}),
  };
}

function normalizedHeaderRecord(
  value: unknown,
): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const headers: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "string") {
      headers[key.toLowerCase()] = raw.trim().toLowerCase();
      continue;
    }
    if (Array.isArray(raw)) {
      const first = raw.find((entry): entry is string => typeof entry === "string");
      if (first) headers[key.toLowerCase()] = first.trim().toLowerCase();
    }
  }
  return headers;
}

function requestHeaderValue(
  params: Record<string, unknown>,
  name: string,
): string | null {
  const headerName = name.toLowerCase();
  const nested = normalizedHeaderRecord(params.headers);
  if (nested && nested[headerName] !== undefined) return nested[headerName]!;
  const direct = normalizedHeaderRecord(params);
  return direct?.[headerName] ?? null;
}

const CHROMIUM_INTERNAL_TELEMETRY_HOSTS = new Set([
  "update.googleapis.com",
  "clients2.google.com",
  "safebrowsing.googleapis.com",
  "optimizationguide-pa.googleapis.com",
  "clientservices.googleapis.com",
  "content-autofill.googleapis.com",
]);

const TELEMETRY_SUBDOMAIN_LABELS = new Set([
  "log",
  "logs",
  "logger",
  "metrics",
  "metric",
  "telemetry",
  "analytics",
  "beacon",
  "collect",
  "tracker",
  "tracking",
  "apm",
  "rum",
  "sentry",
  "ping",
  "perf",
  "trace",
]);

const BACKGROUND_TELEMETRY_PATH_RE =
  /\/(?:v\d+\/)?(?:log|logs|logger|telemetry|metrics|metric|beacon|collect|analytics|heartbeat|ping|rum|apm|trace|expose|exposure|gaia|gaia-gateway|fingerprint|buvid|wbi|web-log|log-web)(?:\/|$)/i;

const SENSITIVE_OR_MUTATION_WORDS = new Set([
  "login",
  "signin",
  "signup",
  "auth",
  "oauth",
  "token",
  "password",
  "passwd",
  "credential",
  "credentials",
  "checkout",
  "pay",
  "payment",
  "order",
  "orders",
  "purchase",
  "billing",
  "comment",
  "comments",
  "reply",
  "post",
  "publish",
  "message",
  "messages",
  "send",
  "mail",
  "email",
  "delete",
  "remove",
  "upload",
  "submit",
  "profile",
  "settings",
  "account",
  "transfer",
  "withdraw",
  "create",
  "update",
  "edit",
  "add",
  "save",
  "write",
  "invite",
  "share",
  "revoke",
  "approve",
  "cancel",
  "book",
  "register",
  "verify",
  "graphql",
  "mutate",
]);

function hasSensitiveOrMutationSegment(rawPath: string): boolean {
  const pathname = rawPath.split(/[?#]/, 1)[0] ?? "";
  for (const seg of pathname.split("/").filter(Boolean)) {
    const normalized = seg
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase();
    if (SENSITIVE_OR_MUTATION_WORDS.has(normalized)) return true;
    for (const token of normalized.split(/[-_.]+/)) {
      if (SENSITIVE_OR_MUTATION_WORDS.has(token)) return true;
    }
  }
  return false;
}

function isTelemetrySubdomainHost(host: string | null): boolean {
  if (!host) return false;
  const labels = host.trim().toLowerCase().split(".").filter(Boolean);
  return labels.length >= 3 && TELEMETRY_SUBDOMAIN_LABELS.has(labels[0]!);
}

function isKnownBrowserServiceTelemetry(
  host: string | null,
  path: string | null,
): boolean {
  if (!host) return false;
  const h = host.toLowerCase();
  if (CHROMIUM_INTERNAL_TELEMETRY_HOSTS.has(h)) return true;
  const p = (path ?? "").toLowerCase();
  if (h === "accounts.google.com" && p.startsWith("/listaccounts")) return true;
  if (h === "play.google.com" && p.startsWith("/log")) return true;
  return false;
}

export function isBrowserBackgroundTelemetry(action: NormalizedAction): boolean {
  if (action.kind !== "http" || action.client !== "browser") return false;
  const method = action.httpMethod;
  if (!method || ["GET", "HEAD", "OPTIONS", "CONNECT"].includes(method)) {
    return false;
  }
  const mode = requestHeaderValue(action.params, "sec-fetch-mode");
  const dest = requestHeaderValue(action.params, "sec-fetch-dest");
  const site = requestHeaderValue(action.params, "sec-fetch-site");
  if (
    site !== "cross-site" &&
    mode !== "navigate" &&
    dest !== "document" &&
    isKnownBrowserServiceTelemetry(action.host, action.path)
  ) {
    return true;
  }
  const rawPath = action.path ?? "";
  if (
    method === "POST" &&
    mode === "no-cors" &&
    dest === "empty" &&
    (site === "none" || site === "same-site" || site === "same-origin")
  ) {
    return !hasSensitiveOrMutationSegment(rawPath);
  }
  if (
    method === "POST" &&
    mode === "cors" &&
    dest === "empty" &&
    (site === "same-site" || site === "same-origin")
  ) {
    if (hasSensitiveOrMutationSegment(rawPath)) return false;
    const pathname = rawPath.split(/[?#]/, 1)[0]!.toLowerCase();
    return (
      isTelemetrySubdomainHost(action.host) ||
      BACKGROUND_TELEMETRY_PATH_RE.test(pathname)
    );
  }
  return false;
}

export function isLoopbackIpv4Literal(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || parts[0] !== "127") return false;
  return parts.slice(1).every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const value = Number(part);
    return value <= 255 && String(value) === part;
  });
}

export function isTrustedLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized === "::1" ||
    normalized === "0:0:0:0:0:0:0:1" ||
    isLoopbackIpv4Literal(normalized)
  );
}

export function taintedEgressReasonCode(
  runTaintSources: readonly string[] | undefined,
): SentinelReasonCode {
  const sources = runTaintSources ?? [];
  const injectionOnly =
    sources.length > 0 &&
    sources.every((source) => source === "prompt_injection_detected");
  return injectionOnly
    ? "prompt_injection_egress_requires_approval"
    : "tainted_egress_requires_approval";
}

export function taintedEgressHostFor(action: NormalizedAction): string | null {
  if (action.kind === "http") return action.host ?? action.target;
  if (action.kind === "tool" && action.target.toLowerCase() === "browser") {
    if (action.action === "browser_navigate") {
      const host = action.host;
      if (!host || isTrustedLoopbackHost(host)) return null;
      return host;
    }
    if (
      action.action === "browser_download" ||
      action.action === "browser_upload"
    ) {
      if (action.host && isTrustedLoopbackHost(action.host)) return null;
      return action.host ?? "browser";
    }
    if (
      action.action === "browser_browse" ||
      action.action === "browser_deep_research"
    ) {
      return action.host ?? "browser";
    }
  }
  return null;
}
