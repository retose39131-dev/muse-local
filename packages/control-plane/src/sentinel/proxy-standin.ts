import {
  formatSentinelReason,
  type SentinelReasonCode,
  type SentinelReasonParams,
} from "@muse/shared";
import { hostMatchesPattern } from "./host-match.js";
import type { PolicyDecision } from "./policy.js";
import type { ProxyApprovalParams } from "./proxy-params.js";
import type { HeaderMap } from "./proxy-headers.js";
import {
  STANDIN_TOKEN_PATTERN,
  type StandInTokenRecord,
} from "./standin-service.js";

export interface StandInTokenLookup {
  findByToken(token: string): StandInTokenRecord | null;
}

export interface SubstituteStandInDeps {
  tokens: StandInTokenLookup;
  getSecret: (scope: string, name: string) => string | null;
}

export type StandInValidation =
  | {
      ok: true;
      bindings: Array<{ token: string; record: StandInTokenRecord }>;
    }
  | {
      ok: false;
      reason: string;
      reasonCode: Extract<
        SentinelReasonCode,
        `security_standin_token_${string}`
      >;
      reasonParams: SentinelReasonParams;
      details: Record<string, unknown>;
    };

export type SubstituteStandInTokensResult =
  | { ok: true; headers: HeaderMap; tokens: string[] }
  | {
      ok: false;
      status: number;
      code: string;
      decision: PolicyDecision;
      params: ProxyApprovalParams;
      tokens: string[];
      security: Record<string, unknown>;
    };

export function extractStandInTokens(headers: HeaderMap): string[] {
  const tokens = new Set<string>();
  for (const value of Object.values(headers)) {
    const regex = new RegExp(STANDIN_TOKEN_PATTERN.source, "g");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(value)) !== null) {
      if (match[0]) tokens.add(match[0]);
    }
  }
  return [...tokens];
}

export function replaceStandInTokens(
  headers: HeaderMap,
  replacements: ReadonlyMap<string, string>,
): HeaderMap {
  if (replacements.size === 0) return { ...headers };
  const tokens = [...replacements.keys()].sort((a, b) => b.length - a.length);
  const result: HeaderMap = {};
  for (const [key, value] of Object.entries(headers)) {
    let nextValue = value;
    for (const token of tokens) {
      const replacement = replacements.get(token);
      if (replacement !== undefined && nextValue.includes(token)) {
        nextValue = nextValue.split(token).join(replacement);
      }
    }
    result[key] = nextValue;
  }
  return result;
}

export function standInBindingDenialDecision(
  validation: Extract<StandInValidation, { ok: false }>,
): PolicyDecision {
  return {
    effect: "deny",
    source: "security",
    policyId: null,
    policyName: "Stand-in Token binding",
    reason: validation.reason,
    reasonCode: validation.reasonCode,
    reasonParams: validation.reasonParams,
  };
}

export function validateStandInTokens(
  tokens: readonly string[],
  host: string,
  method: string,
  registry: StandInTokenLookup,
): StandInValidation {
  const bindings: Array<{ token: string; record: StandInTokenRecord }> = [];
  for (const token of tokens) {
    const record = registry.findByToken(token);
    if (!record) {
      const reasonParams: SentinelReasonParams = { host };
      return {
        ok: false,
        reason: formatSentinelReason(
          "security_standin_token_unknown",
          reasonParams,
        ),
        reasonCode: "security_standin_token_unknown",
        reasonParams,
        details: {
          severity: "high",
          event: "standin_token_binding_violation",
          reason: "unknown_token",
          host,
          method,
          tokenPrefix: token.slice(0, 16),
        },
      };
    }
    const hostAllowed = record.allowedHosts.some((pattern) =>
      hostMatchesPattern(host, pattern),
    );
    if (!hostAllowed) {
      const reasonParams: SentinelReasonParams = {
        tokenLabel: record.label,
        boundHosts: record.allowedHosts.join(", "),
        host,
      };
      return {
        ok: false,
        reason: formatSentinelReason(
          "security_standin_token_cross_domain",
          reasonParams,
        ),
        reasonCode: "security_standin_token_cross_domain",
        reasonParams,
        details: {
          severity: "high",
          event: "standin_token_binding_violation",
          reason: "cross_domain_leak_attempt",
          host,
          method,
          tokenLabel: record.label,
          tokenPrefix: record.tokenPrefix,
          boundHosts: record.allowedHosts,
        },
      };
    }
    if (
      record.allowedMethods &&
      !record.allowedMethods.includes(method.toUpperCase())
    ) {
      const reasonParams: SentinelReasonParams = {
        tokenLabel: record.label,
        method,
        host,
      };
      return {
        ok: false,
        reason: formatSentinelReason(
          "security_standin_token_unbound_method",
          reasonParams,
        ),
        reasonCode: "security_standin_token_unbound_method",
        reasonParams,
        details: {
          severity: "high",
          event: "standin_token_binding_violation",
          reason: "unbound_method",
          host,
          method,
          tokenLabel: record.label,
          tokenPrefix: record.tokenPrefix,
          boundHosts: record.allowedHosts,
          boundMethods: record.allowedMethods,
        },
      };
    }
    bindings.push({ token, record });
  }
  return { ok: true, bindings };
}

export function substituteStandInTokens(
  headers: HeaderMap,
  host: string,
  method: string,
  deps: SubstituteStandInDeps,
): SubstituteStandInTokensResult {
  const tokens = extractStandInTokens(headers);
  const validation = validateStandInTokens(tokens, host, method, deps.tokens);
  if (!validation.ok) {
    return {
      ok: false,
      status: 403,
      code: "STANDIN_TOKEN_BINDING_VIOLATION",
      decision: standInBindingDenialDecision(validation),
      params: {
        url: `${host}`,
        method,
        headers,
      },
      tokens,
      security: validation.details,
    };
  }
  const replacements = new Map<string, string>();
  for (const binding of validation.bindings) {
    const secret = deps.getSecret(
      binding.record.vaultScope,
      binding.record.vaultName,
    );
    if (secret === null) {
      const reasonParams: SentinelReasonParams = {
        vaultScope: binding.record.vaultScope,
        vaultName: binding.record.vaultName,
        tokenLabel: binding.record.label,
      };
      return {
        ok: false,
        status: 500,
        code: "STANDIN_SECRET_UNAVAILABLE",
        decision: {
          effect: "deny",
          source: "security",
          policyId: null,
          policyName: "Stand-in Token binding",
          reason: formatSentinelReason(
            "security_standin_secret_unavailable",
            reasonParams,
          ),
          reasonCode: "security_standin_secret_unavailable",
          reasonParams,
        },
        params: {
          url: `${host}`,
          method,
          headers,
        },
        tokens,
        security: {
          severity: "high",
          event: "standin_secret_unavailable",
          host,
          method,
          tokenLabel: binding.record.label,
          tokenPrefix: binding.record.tokenPrefix,
          vaultScope: binding.record.vaultScope,
          vaultName: binding.record.vaultName,
        },
      };
    }
    replacements.set(binding.token, secret);
  }
  return {
    ok: true,
    headers: replaceStandInTokens(headers, replacements),
    tokens,
  };
}
