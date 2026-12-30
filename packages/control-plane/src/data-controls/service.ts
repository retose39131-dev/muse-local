import { asc, eq } from "drizzle-orm";
import {
  normalizeSafeFeedUrl,
  type DataExportResponse,
  type DataResetResponse,
  type ExportMessageDto,
  type ExportSystemFileDto,
  type IdeaDto,
  type OwnerProfile,
} from "@muse/shared";
import type { ArtifactService } from "../artifacts/service.js";
import type { AssistantService } from "../assistant/service.js";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import {
  artifacts,
  feedPosts,
  goals,
  ideas,
  memories,
  messages,
  routines,
  runTaints,
  systemFiles,
  threads,
} from "../db/schema.js";
import type { GoalService } from "../goals/service.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { MemoryService } from "../memory/service.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { RoutineService } from "../routines/service.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SearchSettingsService } from "../web/search-settings.js";
import type { OwnerSettingsService } from "../settings/owner-settings.js";
import type { SentinelService } from "../sentinel/service.js";

export interface DataControlsServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
  serviceName: string;
  version: string;
  chat: ChatOrchestrator;
  memory: MemoryService;
  goals: GoalService;
  routines: RoutineService;
  artifacts: ArtifactService;
  assistant: AssistantService;
  models: ModelSettingsService;
  ownerSettings: OwnerSettingsService;
  notifications: NotificationService;
  searchSettings: SearchSettingsService;
  sentinel: SentinelService;
  sandboxClient: SandboxClientLike;
  realtime?: RealtimeHub;
}

function iso(value: number): string {
  return new Date(value).toISOString();
}

function baseName(filePath: string): string {
  return filePath.replace(/\\/g, "/").split("/").pop() || filePath;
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
  private readonly artifacts: ArtifactService;
  private readonly assistant: AssistantService;
  private readonly models: ModelSettingsService;
  private readonly ownerSettings: OwnerSettingsService;
  private readonly notifications: NotificationService;
  private readonly searchSettings: SearchSettingsService;
  private readonly sentinel: SentinelService;
  private readonly sandboxClient: SandboxClientLike;
  private readonly realtime?: RealtimeHub;

  constructor(options: DataControlsServiceOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
    this.serviceName = options.serviceName;
    this.version = options.version;
    this.chat = options.chat;
    this.memory = options.memory;
    this.goals = options.goals;
    this.routines = options.routines;
    this.artifacts = options.artifacts;
    this.assistant = options.assistant;
    this.models = options.models;
    this.ownerSettings = options.ownerSettings;
    this.notifications = options.notifications;
    this.searchSettings = options.searchSettings;
    this.sentinel = options.sentinel;
    this.sandboxClient = options.sandboxClient;
    this.realtime = options.realtime;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private exportMessages(): ExportMessageDto[] {
    return this.db
      .select()
      .from(messages)
      .orderBy(asc(messages.id))
      .all()
      .map((row) => ({
        id: row.id,
        threadId: row.threadId,
        role: row.role,
        content: row.content,
        status: row.status,
        runId: row.runId,
        toolCallId: row.toolCallId,
        toolName: row.toolName,
        toolCalls: row.toolCalls,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        options: row.options,
        selectedOption: row.selectedOption,
        replyToMessageId: row.replyToMessageId,
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      }));
  }

  private exportSystemFiles(): ExportSystemFileDto[] {
    return this.db
      .select()
      .from(systemFiles)
      .orderBy(asc(systemFiles.path))
      .all()
      .map((row) => ({
        path: row.path,
        name: baseName(row.path),
        content: row.content,
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      }));
  }

  /** Pure read of persisted ideas without triggering starter-idea seeding. */
  private exportIdeas(): IdeaDto[] {
    return this.db
      .select()
      .from(ideas)
      .orderBy(asc(ideas.id))
      .all()
      .map((row) => {
        const status: IdeaDto["status"] =
          row.status === "dismissed" || row.status === "started" ? row.status : "active";
        return {
          id: row.id,
          category: row.category,
          title: row.title,
          description: row.description,
          prompt: row.prompt,
          status,
          source: row.source === "agent" ? "agent" : "default",
          createdAt: iso(row.createdAt),
          updatedAt: iso(row.updatedAt),
        };
      });
  }

  /** Pure read of persisted feed posts without truncation. */
  private exportFeed() {
    return this.db
      .select()
      .from(feedPosts)
      .orderBy(asc(feedPosts.createdAt), asc(feedPosts.id))
      .all()
      .map((row) => ({
        id: row.id,
        title: row.title,
        content: row.content,
        summary: row.summary,
        url: normalizeSafeFeedUrl(row.url),
        source: row.source,
        category: row.category,
        tags: safeTags(row.tags),
        threadId: row.threadId,
        runId: row.runId,
        liked: row.liked,
        createdAt: iso(row.createdAt),
      }));
  }

  async buildExport(owner: OwnerProfile): Promise<DataExportResponse> {
    return {
      schemaVersion: 1,
      exportedAt: new Date(this.nowMs()).toISOString(),
      service: this.serviceName,
      version: this.version,
      owner,
      threads: this.chat.listThreads({ archived: "all" }),
      messages: this.exportMessages(),
      memories: this.memory.list(),
      goals: this.goals.list(),
      ideas: this.exportIdeas(),
      feed: this.exportFeed(),
      routines: this.routines.list(),
      artifacts: this.artifacts.list(),
      systemFiles: this.exportSystemFiles(),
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
    for (const run of this.chat.listActiveRunSummaries()) {
      try {
        this.chat.cancelRun(run.runId);
      } catch {
        // The Run may already be terminal; reset continues.
      }
    }

    for (const artifact of this.artifacts.list()) {
      try {
        await this.artifacts.delete(artifact.id);
      } catch {
        this.db.delete(artifacts).where(eq(artifacts.id, artifact.id)).run();
      }
    }

    let sandboxReset = false;
    if (this.sandboxClient.isConfigured()) {
      try {
        await this.sandboxClient.resetWorkspace({ clearBrowserProfile: true });
        sandboxReset = true;
      } catch {
        sandboxReset = false;
      }
    }

    const threadIds = this.db
      .select({ id: threads.id })
      .from(threads)
      .all()
      .map((row) => row.id);

    this.db.transaction((tx) => {
      tx.delete(goals).run();
      tx.delete(routines).run();
      tx.delete(ideas).run();
      tx.delete(feedPosts).run();
      tx.delete(memories).run();
      tx.delete(systemFiles).run();
      tx.delete(artifacts).run();
      tx.delete(runTaints).run();
      tx.delete(threads).run();
    });

    this.routines.rescheduleAll();
    this.chat.ensureMainThread();

    for (const threadId of threadIds) {
      this.realtime?.broadcast({ type: "thread.deleted", threadId });
    }
    this.realtime?.broadcast({
      type: "memory.updated",
      action: "deleted",
      memory: null,
      memoryId: null,
    });

    return {
      reset: true,
      resetAt: new Date(this.nowMs()).toISOString(),
      sandboxReset,
      preserved: { owner: true, masterKey: true },
    };
  }
}

function safeTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}
