import {
  type ForgetConfirmRequest,
  type ForgetPlanCreateRequest,
  type ForgetPlanDto,
  type ForgetTargetItem,
} from "@muse/shared";
import type { ArtifactService } from "../artifacts/service.js";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { AppError } from "../errors.js";
import type { EventHookService } from "../event-hooks/service.js";
import type { FeedService } from "../feed/service.js";
import type { GoalService } from "../goals/service.js";
import type { IdeasService } from "../ideas/service.js";
import type { MemoryService } from "../memory/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { RoutineService } from "../routines/service.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SystemFilesService } from "../system-files/service.js";
import { scanForgetDomain } from "./forget-candidates.js";
import {
  emptyForgetCounts,
  toForgetPlanDto,
  type ForgetResultPayload,
} from "./forget-dto.js";
import {
  executeForgetPlanCleanup,
  type ForgetExecutionDeps,
} from "./forget-execution.js";
import {
  buildForgetPlanRow,
  expireForgetPlanIfDue,
  insertForgetPlanRow,
  listForgetPlanRows,
  markForgetPlanCancelled,
  markForgetPlanConfirmed,
  persistForgetPlanResultJson,
  requireForgetPlanRow,
  requirePendingForgetPlanRow,
  validateForgetPlanCreateInput,
} from "./forget-plan-store.js";

export { isCoreSystemFilePath } from "./forget-paths.js";

export const DEFAULT_FORGET_PLAN_TTL_MS = 15 * 60_000;

export interface ForgetServiceOptions {
  db: MuseDatabase;
  memory: Pick<MemoryService, "delete">;
  goals: Pick<GoalService, "delete">;
  feed: Pick<FeedService, "delete">;
  ideas: Pick<IdeasService, "delete">;
  routines: Pick<RoutineService, "delete">;
  eventHooks?: Pick<EventHookService, "delete">;
  artifacts: Pick<ArtifactService, "delete">;
  systemFiles?: Pick<SystemFilesService, "getCoreContentSync">;
  sandboxClient?: SandboxClientLike;
  chat?: Pick<ChatOrchestrator, "deleteThread"> &
    Partial<Pick<ChatOrchestrator, "deleteMessage">>;
  realtime?: Pick<RealtimeHub, "broadcast">;
  clock?: () => Date;
  planTtlMs?: number;
}

export type CreateForgetPlanInput = ForgetPlanCreateRequest & {
  threadId?: string | null;
  runId?: string | null;
};

export class ForgetService {
  private readonly db: MuseDatabase;
  private readonly memory: Pick<MemoryService, "delete">;
  private readonly goals: Pick<GoalService, "delete">;
  private readonly feed: Pick<FeedService, "delete">;
  private readonly ideas: Pick<IdeasService, "delete">;
  private readonly routines: Pick<RoutineService, "delete">;
  private readonly eventHooks?: Pick<EventHookService, "delete">;
  private readonly artifacts: Pick<ArtifactService, "delete">;
  private readonly sandboxClient?: SandboxClientLike;
  private readonly chat?: Pick<ChatOrchestrator, "deleteThread"> &
    Partial<Pick<ChatOrchestrator, "deleteMessage">>;
  private readonly realtime?: Pick<RealtimeHub, "broadcast">;
  private readonly clock: () => Date;
  private readonly planTtlMs: number;
  private readonly inFlightPlans = new Set<string>();

  constructor(options: ForgetServiceOptions) {
    this.db = options.db;
    this.memory = options.memory;
    this.goals = options.goals;
    this.feed = options.feed;
    this.ideas = options.ideas;
    this.routines = options.routines;
    this.eventHooks = options.eventHooks;
    this.artifacts = options.artifacts;
    this.sandboxClient = options.sandboxClient;
    this.chat = options.chat;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    this.planTtlMs = Math.max(
      1_000,
      Math.trunc(options.planTtlMs ?? DEFAULT_FORGET_PLAN_TTL_MS),
    );
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private executionDeps(): ForgetExecutionDeps {
    return {
      db: this.db,
      memory: this.memory,
      goals: this.goals,
      feed: this.feed,
      ideas: this.ideas,
      routines: this.routines,
      eventHooks: this.eventHooks,
      artifacts: this.artifacts,
      sandboxClient: this.sandboxClient,
      chat: this.chat,
      realtime: this.realtime,
    };
  }

  private broadcastUpdated(plan: ForgetPlanDto): ForgetPlanDto {
    this.realtime?.broadcast({ type: "forget_plan.updated", plan });
    return plan;
  }

  async createPlan(input: CreateForgetPlanInput): Promise<ForgetPlanDto> {
    const { query, domains, maxPerDomain } =
      validateForgetPlanCreateInput(input);
    const needle = query.toLowerCase();
    const counts = emptyForgetCounts();
    const targets: ForgetTargetItem[] = [];
    for (const domain of domains) {
      const domainHits = await scanForgetDomain(
        { db: this.db, sandboxClient: this.sandboxClient },
        domain,
        needle,
        maxPerDomain,
      );
      counts[domain] = domainHits.length;
      targets.push(...domainHits);
    }
    const row = buildForgetPlanRow(
      {
        query,
        domains,
        targets,
        counts,
        threadId: input.threadId,
        runId: input.runId,
      },
      this.nowMs(),
      this.planTtlMs,
    );
    insertForgetPlanRow(this.db, row);
    return this.broadcastUpdated(toForgetPlanDto(row));
  }

  listPlans(limit = 50): ForgetPlanDto[] {
    const bounded = Math.min(Math.max(Math.trunc(limit), 1), 200);
    return listForgetPlanRows(this.db, bounded).map((row) =>
      toForgetPlanDto(
        expireForgetPlanIfDue(this.db, row, () => this.nowMs()),
      ),
    );
  }

  getPlan(planId: string): ForgetPlanDto {
    return toForgetPlanDto(
      expireForgetPlanIfDue(
        this.db,
        requireForgetPlanRow(this.db, planId),
        () => this.nowMs(),
      ),
    );
  }

  cancelPlan(planId: string): ForgetPlanDto {
    if (this.inFlightPlans.has(planId)) {
      throw new AppError(
        409,
        "FORGET_PLAN_IN_PROGRESS",
        `Forget plan ${planId} is already in progress`,
      );
    }
    this.inFlightPlans.add(planId);
    try {
      requirePendingForgetPlanRow(
        this.db,
        planId,
        "cancelled",
        () => this.nowMs(),
        (plan) => this.broadcastUpdated(plan),
      );
      markForgetPlanCancelled(this.db, planId);
      return this.broadcastUpdated(this.getPlan(planId));
    } finally {
      this.inFlightPlans.delete(planId);
    }
  }

  async confirmPlan(
    planId: string,
    input?: ForgetConfirmRequest,
  ): Promise<ForgetPlanDto> {
    if (this.inFlightPlans.has(planId)) {
      throw new AppError(
        409,
        "FORGET_PLAN_IN_PROGRESS",
        `Forget plan ${planId} is already in progress`,
      );
    }
    this.inFlightPlans.add(planId);
    try {
      const plan = toForgetPlanDto(
        requirePendingForgetPlanRow(
          this.db,
          planId,
          "confirmed",
          () => this.nowMs(),
          (updated) => this.broadcastUpdated(updated),
        ),
      );
      if (
        input?.expectedTotalCount !== undefined &&
        input.expectedTotalCount !== plan.totalCount
      ) {
        throw new AppError(
          409,
          "FORGET_PLAN_COUNT_MISMATCH",
          `Expected ${input.expectedTotalCount} targets, but forget plan ${planId} has ${plan.totalCount}`,
        );
      }
      const resultPayload: ForgetResultPayload = await executeForgetPlanCleanup(
        this.executionDeps(),
        plan,
        (partial) => {
          persistForgetPlanResultJson(this.db, planId, partial);
          this.broadcastUpdated(this.getPlan(planId));
        },
      );
      markForgetPlanConfirmed(
        this.db,
        planId,
        this.nowMs(),
        resultPayload,
      );
      return this.broadcastUpdated(this.getPlan(planId));
    } finally {
      this.inFlightPlans.delete(planId);
    }
  }
}
