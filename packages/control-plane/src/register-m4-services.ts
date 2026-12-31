import type { Hono } from "hono";
import type { ArtifactService } from "./artifacts/service.js";
import type { ChatOrchestrator } from "./chat/orchestrator.js";
import { ApiAccessService } from "./credentials/api-access-service.js";
import { ForgetService } from "./data-controls/forget-service.js";
import type { MuseDatabase } from "./db/client.js";
import {
  apiAccessRequests,
  forgetPlans,
  selfImprovementRuns,
} from "./db/schema.js";
import type { EventHookService } from "./event-hooks/service.js";
import { FeedRegenerateService } from "./feed/feed-regenerate-service.js";
import type { FeedService } from "./feed/service.js";
import { GoalSubgoalsService } from "./goals/goal-subgoals-service.js";
import type { GoalService } from "./goals/service.js";
import type { MuseAppEnv } from "./http/context.js";
import { registerApiAccessRoutes } from "./http/routes/api-access-routes.js";
import { registerFeedRegenerateRoutes } from "./http/routes/feed-regenerate-routes.js";
import { registerForgetRoutes } from "./http/routes/forget-routes.js";
import { registerGoalDetailRoutes } from "./http/routes/goal-detail-routes.js";
import { registerSelfImprovementRoutes } from "./http/routes/self-improvement-routes.js";
import type { IdeasService } from "./ideas/service.js";
import type { LlmGateway } from "./llm/gateway.js";
import type { ModelSettingsService } from "./llm/settings.js";
import type { MemoryService } from "./memory/service.js";
import type { RealtimeHub } from "./realtime/hub.js";
import type { RoutineService } from "./routines/service.js";
import type { SandboxClientLike } from "./sandbox/client.js";
import { SelfImprovementService } from "./self-improvement/service.js";
import type { SentinelService } from "./sentinel/service.js";
import type { SkillsService } from "./skills/service.js";
import type { SystemFilesService } from "./system-files/service.js";
import type { UsageService } from "./usage/service.js";
import type { Vault } from "./vault/vault.js";

export interface Milestone4Services {
  apiAccess: ApiAccessService;
  forget: ForgetService;
  goalSubgoals: GoalSubgoalsService;
  feedRegenerate: FeedRegenerateService;
  selfImprovement: SelfImprovementService;
  resetData: () => void;
  close: () => void;
}

export function createMilestone4Services(deps: {
  db: MuseDatabase;
  vault: Vault;
  sentinel: SentinelService;
  realtime: RealtimeHub;
  clock: () => Date;
  memory: MemoryService;
  goals: GoalService;
  feed: FeedService;
  ideas: IdeasService;
  routines: RoutineService;
  eventHooks: EventHookService;
  artifacts: ArtifactService;
  systemFiles: SystemFilesService;
  chat: ChatOrchestrator;
  sandboxClient: SandboxClientLike;
  skills: SkillsService;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  selfImprovementSweepIntervalMs?: number;
}): Milestone4Services {
  const apiAccess = new ApiAccessService({
    db: deps.db,
    vault: deps.vault,
    standInTokens: deps.sentinel.standInTokens,
    realtime: deps.realtime,
    clock: deps.clock,
  });
  const forget = new ForgetService({
    db: deps.db,
    memory: deps.memory,
    goals: deps.goals,
    feed: deps.feed,
    ideas: deps.ideas,
    routines: deps.routines,
    eventHooks: deps.eventHooks,
    artifacts: deps.artifacts,
    systemFiles: deps.systemFiles,
    chat: deps.chat,
    realtime: deps.realtime,
    clock: deps.clock,
  });
  const goalSubgoals = new GoalSubgoalsService({
    db: deps.db,
    goals: deps.goals,
    realtime: deps.realtime,
    clock: deps.clock,
  });
  const feedRegenerate = new FeedRegenerateService({
    feed: deps.feed,
    models: deps.models,
    gateway: deps.gateway,
    usage: deps.usage,
    memory: deps.memory,
    goals: deps.goals,
    clock: deps.clock,
  });
  const selfImprovement = new SelfImprovementService({
    db: deps.db,
    clock: deps.clock,
    realtime: deps.realtime,
    memory: deps.memory,
    sandboxClient: deps.sandboxClient,
    skills: deps.skills,
    ideas: deps.ideas,
    regenerateFeed: (input) => feedRegenerate.regenerate(input),
    models: deps.models,
    usage: deps.usage,
    ...(deps.selfImprovementSweepIntervalMs !== undefined
      ? { sweepIntervalMs: deps.selfImprovementSweepIntervalMs }
      : {}),
  });

  return {
    apiAccess,
    forget,
    goalSubgoals,
    feedRegenerate,
    selfImprovement,
    resetData: () => {
      for (const req of apiAccess.list()) {
        try {
          apiAccess.revoke(req.id);
        } catch {
          /* Best-effort revoke before wiping rows. */
        }
      }
      deps.db.delete(apiAccessRequests).run();
      deps.db.delete(forgetPlans).run();
      deps.db.delete(selfImprovementRuns).run();
    },
    close: () => {
      selfImprovement.close();
    },
  };
}

export function registerMilestone4Routes(
  app: Hono<MuseAppEnv>,
  m4: Milestone4Services,
): void {
  registerApiAccessRoutes(app, { apiAccess: m4.apiAccess });
  registerForgetRoutes(app, { forget: m4.forget });
  registerGoalDetailRoutes(app, { goalSubgoals: m4.goalSubgoals });
  registerFeedRegenerateRoutes(app, { feedRegenerate: m4.feedRegenerate });
  registerSelfImprovementRoutes(app, { selfImprovement: m4.selfImprovement });
}
