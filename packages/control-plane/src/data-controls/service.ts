import { eq } from "drizzle-orm";
import type { DataExportResponse, DataResetResponse, OwnerProfile } from "@muse/shared";
import type { ArtifactService } from "../artifacts/service.js";
import type { AssistantService } from "../assistant/service.js";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import {
  artifacts, backgroundSubagents, eventHooks, feedPosts, goals, ideas, memories, routines,
  runTaints, systemFiles, threads,
} from "../db/schema.js";
import type { GoalService } from "../goals/service.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { MemoryService } from "../memory/service.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { RoutineService } from "../routines/service.js";
import type { EventHookService } from "../event-hooks/service.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SearchSettingsService } from "../web/search-settings.js";
import type { OwnerSettingsService } from "../settings/owner-settings.js";
import type { SentinelService } from "../sentinel/service.js";
import { exportFeed, exportIdeas, exportMessages, exportSystemFiles } from "./export-builders.js";

export interface DataControlsServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
  serviceName: string;
  version: string;
  chat: ChatOrchestrator;
  memory: MemoryService;
  goals: GoalService;
  routines: RoutineService;
  eventHooks?: EventHookService;
  artifacts: ArtifactService;
  assistant: AssistantService;
  models: ModelSettingsService;
  ownerSettings: OwnerSettingsService;
  notifications: NotificationService;
  searchSettings: SearchSettingsService;
  sentinel: SentinelService;
  sandboxClient: SandboxClientLike;
  realtime?: RealtimeHub;
  onBeforeReset?: () => Promise<void> | void;
  onResetCleanup?: () => Promise<void> | void;
}

/**
 * Owner-facing data controls: secret-free full export and a guarded reset that
 * wipes user content while preserving Owner authentication and the master key.
 */
export class DataControlsService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly serviceName: string;
  private readonly version: string;
  private readonly chat: ChatOrchestrator;
  private readonly memory: MemoryService;
  private readonly goals: GoalService;
  private readonly routines: RoutineService;
  private readonly eventHooks?: EventHookService;
  private readonly artifacts: ArtifactService;
  private readonly assistant: AssistantService;
  private readonly models: ModelSettingsService;
  private readonly ownerSettings: OwnerSettingsService;
  private readonly notifications: NotificationService;
  private readonly searchSettings: SearchSettingsService;
  private readonly sentinel: SentinelService;
  private readonly sandboxClient: SandboxClientLike;
  private readonly realtime?: RealtimeHub;
  private readonly onBeforeReset?: () => Promise<void> | void;
  private readonly onResetCleanup?: () => Promise<void> | void;

  constructor(options: DataControlsServiceOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
    this.serviceName = options.serviceName;
    this.version = options.version;
    this.chat = options.chat;
    this.memory = options.memory;
    this.goals = options.goals;
    this.routines = options.routines;
    this.eventHooks = options.eventHooks;
    this.artifacts = options.artifacts;
    this.assistant = options.assistant;
    this.models = options.models;
    this.ownerSettings = options.ownerSettings;
    this.notifications = options.notifications;
    this.searchSettings = options.searchSettings;
    this.sentinel = options.sentinel;
    this.sandboxClient = options.sandboxClient;
    this.realtime = options.realtime;
    this.onBeforeReset = options.onBeforeReset;
    this.onResetCleanup = options.onResetCleanup;
  }

  private nowMs(): number { return this.clock().getTime(); }

  async buildExport(owner: OwnerProfile): Promise<DataExportResponse> {
    return {
      schemaVersion: 1,
      exportedAt: new Date(this.nowMs()).toISOString(),
      service: this.serviceName,
      version: this.version,
      owner,
      threads: this.chat.listThreads({ archived: "all" }),
      messages: exportMessages(this.db),
      memories: this.memory.list(),
      goals: this.goals.list(),
      ideas: exportIdeas(this.db),
      feed: exportFeed(this.db),
      routines: this.routines.list(),
      artifacts: this.artifacts.list(),
      systemFiles: exportSystemFiles(this.db),
      settings: {
        assistant: this.assistant.getProfile(),
        models: this.models.getSettings(),
        owner: this.ownerSettings.getSettings(),
        memory: this.memory.getSettings(),
        notifications: this.notifications.getSettings(),
        browserPermissions: this.sentinel.securitySettings.getBrowserPermissions(),
        permissionPresets: this.sentinel.securitySettings.getPresets(),
        search: this.searchSettings.getSettings(),
        policies: this.sentinel.listPolicies(),
        passthroughDomains: this.sentinel.passthrough.list(),
      },
    };
  }

  async resetAll(): Promise<DataResetResponse> {
    try { await this.onBeforeReset?.(); } catch { /* Best-effort pre-reset cleanup. */ }
    for (const run of this.chat.listActiveRunSummaries()) {
      try { this.chat.cancelRun(run.runId); } catch { /* Already terminal. */ }
    }
    for (const artifact of this.artifacts.list()) {
      try { await this.artifacts.delete(artifact.id); }
      catch { this.db.delete(artifacts).where(eq(artifacts.id, artifact.id)).run(); }
    }
    let sandboxReset = false;
    if (this.sandboxClient.isConfigured()) {
      try { await this.sandboxClient.resetWorkspace({ clearBrowserProfile: true }); sandboxReset = true; }
      catch { sandboxReset = false; }
    }

    const threadIds = this.db.select({ id: threads.id }).from(threads).all().map((row) => row.id);

    this.eventHooks?.deleteAll();
    this.db.transaction((tx) => {
      tx.delete(goals).run(); tx.delete(eventHooks).run(); tx.delete(routines).run();
      tx.delete(ideas).run(); tx.delete(feedPosts).run(); tx.delete(memories).run();
      tx.delete(systemFiles).run(); tx.delete(artifacts).run(); tx.delete(runTaints).run();
      tx.delete(backgroundSubagents).run(); tx.delete(threads).run();
    });

    try { await this.onResetCleanup?.(); } catch { /* Best-effort Control Plane cleanup. */ }

    this.routines.rescheduleAll();
    this.chat.ensureMainThread();

    for (const threadId of threadIds) {
      this.realtime?.broadcast({ type: "thread.deleted", threadId });
    }
    this.realtime?.broadcast({
      type: "memory.updated", action: "deleted", memory: null, memoryId: null,
    });

    return {
      reset: true,
      resetAt: new Date(this.nowMs()).toISOString(),
      sandboxReset,
      preserved: { owner: true, masterKey: true },
    };
  }
}
