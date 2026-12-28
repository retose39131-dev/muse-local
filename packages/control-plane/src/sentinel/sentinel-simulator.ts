import type {
  SentinelSimulateRequest,
  SentinelSimulateResponse,
  SentinelSimulateTaintMode,
} from "@muse/shared";
import {
  normalizeAction,
  type PolicyDecision,
  type SentinelAction,
} from "./policy.js";
import type { RunTaintSource } from "./taint.js";

export const SIMULATED_TAINT_SOURCES: Record<
  SentinelSimulateTaintMode,
  readonly RunTaintSource[]
> = {
  none: [],
  sensitive_data: ["private_memory"],
  prompt_injection: ["prompt_injection_detected"],
};

export function normalizeSimulatedHttpAction(
  rawTarget: string,
  rawPath: string | null,
): { target: string; path: string | null } {
  const trimmed = rawTarget.trim();
  const explicitPath = rawPath?.trim() || null;
  if (!trimmed.includes("://") && !trimmed.includes("/") && !trimmed.includes(":")) {
    return { target: trimmed, path: explicitPath };
  }
  const candidate = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!host) return { target: trimmed, path: explicitPath };
    const urlPath = parsed.pathname || "/";
    const derivedPath =
      explicitPath && explicitPath !== "/"
        ? explicitPath
        : urlPath !== "/"
          ? urlPath
          : (explicitPath ?? "/");
    return { target: host, path: derivedPath };
  } catch {
    return { target: trimmed, path: explicitPath };
  }
}

export interface SimulatePolicyContext {
  getPersistedTaintSources: (runId: string) => readonly RunTaintSource[] | null;
  evaluateWithResolvedTaint: (
    action: SentinelAction,
    options: {
      runId: string | null;
      runTainted: boolean;
      runTaintSources: readonly RunTaintSource[];
    },
  ) => PolicyDecision;
}

export function runPolicySimulation(
  request: SentinelSimulateRequest,
  context: SimulatePolicyContext,
): SentinelSimulateResponse {
  const taintMode = request.taintMode ?? "none";
  const simulatedSources = SIMULATED_TAINT_SOURCES[taintMode];
  const runId = request.runId?.trim() || null;
  const persistedSources = runId
    ? context.getPersistedTaintSources(runId)
    : null;
  const runTaintSources = [
    ...new Set<RunTaintSource>([
      ...(persistedSources ?? []),
      ...simulatedSources,
    ]),
  ];
  const runTainted = Boolean(
    persistedSources !== null || runTaintSources.length > 0,
  );
  const cleanedPath = request.path?.trim() || null;
  const httpResolved =
    request.actionKind === "http"
      ? normalizeSimulatedHttpAction(request.target, cleanedPath)
      : { target: request.target.trim(), path: cleanedPath };
  const baseParams = request.params ?? {};
  const existingUrl =
    typeof baseParams.url === "string" && baseParams.url.trim().length > 0;
  let params = baseParams;
  if (
    request.actionKind === "tool" &&
    httpResolved.target.toLowerCase() === "browser" &&
    !existingUrl &&
    httpResolved.path
  ) {
    try {
      const parsed = new URL(httpResolved.path);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        params = { ...baseParams, url: httpResolved.path };
      }
    } catch {
      // Non-URL tool paths stay untouched.
    }
  }
  const action: SentinelAction = {
    kind: request.actionKind,
    target: httpResolved.target,
    method: request.method.trim(),
    path: httpResolved.path,
    params,
  };
  const normalized = normalizeAction(action);
  const decision = context.evaluateWithResolvedTaint(action, {
    runId,
    runTainted,
    runTaintSources,
  });
  return {
    decision: {
      effect: decision.effect,
      source: decision.source,
      policyId: decision.policyId,
      policyName: decision.policyName,
      reason: decision.reason,
      reasonCode: decision.reasonCode ?? null,
      reasonParams: decision.reasonParams ?? null,
    },
    normalizedAction: {
      kind: normalized.kind,
      target: normalized.target,
      method: normalized.method,
      path: normalized.path,
      host: normalized.host,
    },
    taintContext: {
      runTainted,
      taintMode,
      sources: runTaintSources,
    },
  };
}
