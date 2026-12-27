import type { ServerResponse } from "node:http";
import { SENTINEL_PROXY_TOOL_NAME } from "@muse/shared";
import type { Vault } from "../vault/vault.js";
import { normalizeHost } from "./host-match.js";
import type { PolicyDecision, SentinelAction } from "./policy.js";
import type { ProxyApprovalParams } from "./proxy-params.js";
import { buildAuditParams, sendJsonResponse } from "./proxy-headers.js";
import {
  ProxyForwarder,
  type EffectiveProxyRequest,
  type SentinelProxyUpstreamTlsOptions,
} from "./proxy-forwarder.js";
import type { SentinelService } from "./service.js";
import { substituteStandInTokens } from "./proxy-standin.js";

export interface ProxyHttpPipelineOptions {
  sentinel: SentinelService;
  vault: Vault;
  clock: () => Date;
  upstreamTls: SentinelProxyUpstreamTlsOptions;
  isClosing: () => boolean;
}

/** Audits, substitutes Stand-in Tokens and forwards outbound proxy HTTP requests. */
export class ProxyHttpPipeline {
  private readonly sentinel: SentinelService;
  private readonly vault: Vault;
  private readonly clock: () => Date;
  private readonly forwarder: ProxyForwarder;

  constructor(options: ProxyHttpPipelineOptions) {
    this.sentinel = options.sentinel;
    this.vault = options.vault;
    this.clock = options.clock;
    this.forwarder = new ProxyForwarder({
      upstreamTls: options.upstreamTls,
      isClosing: options.isClosing,
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  appendAudit(
    action: SentinelAction,
    decision: PolicyDecision,
    options: { approvalId?: string | null; runId?: string | null } = {},
  ): void {
    this.sentinel.audit.append(action, decision, {
      threadId: null,
      runId: options.runId ?? null,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      approvalId: options.approvalId ?? null,
      createdAt: this.nowMs(),
    });
  }

  evaluateForRun(
    action: SentinelAction,
    runId: string | null,
  ): PolicyDecision {
    return this.sentinel.evaluate(action, {
      runId,
      runTainted: runId ? this.sentinel.isRunTainted(runId) : false,
    });
  }

  auditActionFor(
    action: SentinelAction,
    params: ProxyApprovalParams,
    tokens: readonly string[],
    security?: Record<string, unknown>,
  ): SentinelAction {
    return {
      ...action,
      params: {
        ...buildAuditParams(params, tokens),
        ...(security ? { security } : {}),
      },
    };
  }

  async resolveAndForwardHttp(input: {
    res: ServerResponse;
    request: EffectiveProxyRequest;
    auditActionBase: SentinelAction;
    approvalParams: ProxyApprovalParams;
    appendAllowAudit: boolean;
    decision?: PolicyDecision;
    runId: string | null;
  }): Promise<void> {
    const targetHost = normalizeHost(input.request.url.hostname);
    const method = input.request.method.toUpperCase();
    const substitution = substituteStandInTokens(
      input.request.headers,
      targetHost,
      method,
      {
        tokens: this.sentinel.standInTokens,
        getSecret: (scope, name) => this.vault.getSecret(scope, name),
      },
    );
    if (!substitution.ok) {
      this.appendAudit(
        this.auditActionFor(
          input.auditActionBase,
          {
            ...input.approvalParams,
            url: input.request.url.toString(),
            method,
            headers: input.request.headers,
          },
          substitution.tokens,
          substitution.security,
        ),
        substitution.decision,
        { runId: input.runId },
      );
      sendJsonResponse(input.res, substitution.status, {
        error: {
          code: substitution.code,
          message: substitution.decision.reason,
        },
      });
      return;
    }

    if (input.appendAllowAudit && input.decision) {
      this.appendAudit(
        this.auditActionFor(
          input.auditActionBase,
          {
            ...input.approvalParams,
            url: input.request.url.toString(),
            method,
            headers: input.request.headers,
          },
          substitution.tokens,
        ),
        input.decision,
        { runId: input.runId },
      );
    }

    await this.forwarder.forwardHttp({
      res: input.res,
      request: input.request,
      headers: substitution.headers,
    });
  }
}
