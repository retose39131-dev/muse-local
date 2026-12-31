import type {
  ApprovalDto,
  EventHookCheckResponse,
  EventHookDryRunResponse,
} from "@muse/shared";
import { buildHookAction, parseSeenIds, toEventHookDto } from "./mapper.js";
import {
  actionMatchesApproved,
  evaluateSentinelGate,
  handleApprovalUpdated as syncHookApproval,
} from "./runner-approval.js";
import type {
  EventHookCheckOptions,
  EventHookRunnerDeps,
} from "./runner-contract.js";
import { executeHttpDryRun, executeScriptDryRun } from "./runner-dry-run.js";
import { executeFetchAndDiffCheck } from "./runner-http-check.js";
import { executeScriptHookCheck } from "./runner-script-check.js";

export {
  BASE_EVENT_HOOK_BACKOFF_MS,
  MAX_EVENT_HOOK_EXP_BACKOFF_MS,
  MAX_EVENT_HOOK_RETRY_AFTER_MS,
  computeFailureBackoffUntil,
  computeRetryAfterBackoffUntil,
} from "./runner-backoff.js";
export { toApprovedHookAction } from "./runner-approval.js";
export type {
  EventHookApprovedAction,
  EventHookCheckOptions,
  EventHookRunnerDeps,
} from "./runner-contract.js";

export class EventHookRunner {
  private readonly deps: EventHookRunnerDeps;
  private readonly inFlight = new Set<string>();

  constructor(deps: EventHookRunnerDeps) {
    this.deps = deps;
  }

  private nowMs(): number {
    return this.deps.clock().getTime();
  }

  handleApprovalUpdated(approval: ApprovalDto): void {
    syncHookApproval(this.deps, approval, (hookId, options) => {
      void this.checkNow(hookId, options).catch(() => undefined);
    });
  }

  async checkNow(
    id: string,
    options: EventHookCheckOptions = {},
  ): Promise<EventHookCheckResponse> {
    const row = this.deps.requireRow(id);
    const nowMs = this.nowMs();
    if (this.inFlight.has(id)) {
      return {
        hook: toEventHookDto(row),
        outcome:
          (row.lastStatus as EventHookCheckResponse["outcome"]) ?? "no_change",
        baselineCount: parseSeenIds(row.seenIds).length,
        newItems: [],
        runId: row.lastRunId,
        approvalId: row.pendingApprovalId,
        error: null,
      };
    }

    const currentAction = buildHookAction(row);
    const honorPreApproved =
      Boolean(options.preApproved) &&
      (!options.approvedAction ||
        actionMatchesApproved(currentAction, options.approvedAction));

    if (!honorPreApproved) {
      const gateResult = evaluateSentinelGate(
        this.deps,
        row,
        currentAction,
        options,
        nowMs,
      );
      if (gateResult) return gateResult;
    }

    this.inFlight.add(id);
    try {
      if (row.kind === "script") {
        return await executeScriptHookCheck(this.deps, row, options);
      }
      return await executeFetchAndDiffCheck(this.deps, row, options);
    } finally {
      this.inFlight.delete(id);
    }
  }

  async dryRun(
    id: string,
    options: EventHookCheckOptions = {},
  ): Promise<EventHookDryRunResponse> {
    const row = this.deps.requireRow(id);
    const hookDto = toEventHookDto(row);
    const currentAction = buildHookAction(row);
    const honorPreApproved =
      Boolean(options.preApproved) &&
      (!options.approvedAction ||
        actionMatchesApproved(currentAction, options.approvedAction));

    if (!honorPreApproved) {
      const decision = this.deps.sentinel.evaluate(currentAction, {
        runId: options.runId ?? null,
      });
      if (decision.effect === "deny") {
        return {
          hook: hookDto,
          dryRun: true,
          decision: "blocked",
          outcome: "blocked",
          baselineCount: hookDto.seenCount,
          items: [],
          newItems: [],
          summary: null,
          error: decision.reason,
        };
      }
      if (decision.effect === "ask") {
        return {
          hook: hookDto,
          dryRun: true,
          decision: "waiting_approval",
          outcome: "waiting_approval",
          baselineCount: hookDto.seenCount,
          items: [],
          newItems: [],
          summary: null,
          error: decision.reason,
        };
      }
    }

    if (row.kind === "script") {
      return executeScriptDryRun(this.deps, row, hookDto, options);
    }
    return executeHttpDryRun(this.deps, row, hookDto, options);
  }
}
