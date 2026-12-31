import { eq, sql } from "drizzle-orm";
import {
  SYSTEM_FILE_DEFINITIONS,
  SYSTEM_FILE_PROMPT_NAMES,
  isSystemFileName,
  type SystemFileContentResponse,
  type SystemFilesListResponse,
  type SystemFileName,
} from "@muse/shared";
import type { AssistantService } from "../assistant/service.js";
import type { MuseDatabase } from "../db/client.js";
import { memories, systemFiles } from "../db/schema.js";
import type { MemoryService } from "../memory/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import { listRecursiveSandboxWorkspaceEntries } from "./recursive-list.js";
import {
  buildCoreContentResponse,
  buildCoreFileEntry,
  listSandboxWorkspaceEntries,
  readSandboxWorkspaceContent,
  requireSystemFilePath,
  writeSandboxWorkspaceContent,
} from "./system-files-workspace.js";

type SystemFileRow = typeof systemFiles.$inferSelect;

export interface SystemFilesServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
  sandboxClient?: SandboxClientLike;
  assistant?: AssistantService;
  memory?: MemoryService;
  realtime?: Pick<RealtimeHub, "broadcast">;
}

export class SystemFilesService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly sandboxClient?: SandboxClientLike;
  private readonly assistant?: AssistantService;
  private readonly memory?: MemoryService;
  private readonly realtime?: Pick<RealtimeHub, "broadcast">;
  private syncingMemoryMd = false;
  private pendingSandboxMemoryMd: string | null = null;
  private sandboxMemorySyncPromise: Promise<void> | null = null;

  constructor(options: SystemFilesServiceOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
    this.sandboxClient = options.sandboxClient;
    this.assistant = options.assistant;
    this.memory = options.memory;
    this.realtime = options.realtime;
    this.ensureCoreRows();
  }

  private emitUpdated(file: { name: string; path: string; updatedAt: string | null; isCore: boolean }): void {
    this.realtime?.broadcast({
      type: "system_file.updated",
      path: file.path,
      name: file.name,
      updatedAt: file.updatedAt ?? new Date(this.nowMs()).toISOString(),
      isCore: file.isCore,
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getRow(filePath: string): SystemFileRow | undefined {
    return this.db.select().from(systemFiles).where(eq(systemFiles.path, filePath)).get();
  }

  private writeRow(filePath: string, content: string, now: number): void {
    this.db
      .insert(systemFiles)
      .values({ path: filePath, content, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: systemFiles.path, set: { content, updatedAt: now } })
      .run();
  }

  private initialCoreContent(name: SystemFileName): string {
    if (name === "SOUL.md" && this.assistant) return this.assistant.getSoulMarkdown();
    if (name === "MEMORY.md" && this.memory) return this.memory.exportMarkdown();
    return "";
  }

  private ensureCoreRows(): void {
    const now = this.nowMs();
    for (const definition of SYSTEM_FILE_DEFINITIONS) {
      const existing = this.getRow(definition.name);
      if (!existing) {
        this.writeRow(definition.name, this.initialCoreContent(definition.name), now);
        continue;
      }
      if (definition.name === "SOUL.md") {
        const assistantSoul = this.assistant?.getSoulMarkdown() ?? "";
        if (assistantSoul.trim().length > 0) {
          if (existing.content !== assistantSoul) this.writeRow("SOUL.md", assistantSoul, now);
        } else if (existing.content.trim().length > 0 && this.assistant) {
          this.assistant.updateSoul(existing.content);
        }
      }
    }
  }

  private syncCoreRow(name: SystemFileName, content: string): void {
    const existing = this.getRow(name);
    if (!existing || existing.content !== content) {
      const updatedAt = this.nowMs();
      this.writeRow(name, content, updatedAt);
      this.emitUpdated({ name, path: name, updatedAt: new Date(updatedAt).toISOString(), isCore: true });
    }
  }

  private enqueueSandboxMemoryWrite(markdown: string): Promise<void> {
    if (!this.sandboxClient?.isConfigured()) return Promise.resolve();
    this.pendingSandboxMemoryMd = markdown;
    if (!this.sandboxMemorySyncPromise) {
      this.sandboxMemorySyncPromise = this.drainSandboxMemoryWrites().finally(() => {
        this.sandboxMemorySyncPromise = null;
      });
    }
    return this.sandboxMemorySyncPromise;
  }

  private async drainSandboxMemoryWrites(): Promise<void> {
    while (this.pendingSandboxMemoryMd !== null) {
      const next = this.pendingSandboxMemoryMd;
      this.pendingSandboxMemoryMd = null;
      if (!this.sandboxClient?.isConfigured()) continue;
      try {
        await this.sandboxClient.writeFile("MEMORY.md", next);
      } catch {
        // Best-effort Sandbox mirror must not break Control Plane mutations.
      }
    }
  }

  async flushMemorySync(): Promise<void> {
    while (this.sandboxMemorySyncPromise) {
      await this.sandboxMemorySyncPromise;
    }
  }

  syncSoulFromAssistant(): void {
    if (this.assistant) this.syncCoreRow("SOUL.md", this.assistant.getSoulMarkdown());
  }

  syncMemoryMarkdown(): void {
    if (this.syncingMemoryMd || !this.memory) return;
    const markdown = this.memory.exportMarkdown();
    this.syncCoreRow("MEMORY.md", markdown);
    void this.enqueueSandboxMemoryWrite(markdown);
  }

  getCoreContentSync(name: SystemFileName): string {
    if (name === "SOUL.md" && this.assistant) return this.assistant.getSoulMarkdown();
    if (name === "MEMORY.md" && this.memory) return this.memory.exportMarkdown();
    return this.getRow(name)?.content ?? "";
  }

  private coreUpdatedAtMs(name: SystemFileName): number {
    let updatedAt = this.getRow(name)?.updatedAt ?? 0;
    if (name === "MEMORY.md") {
      const latest = this.db.select({ max: sql<number | null>`max(${memories.updatedAt})` }).from(memories).get();
      if (typeof latest?.max === "number" && latest.max > updatedAt) updatedAt = latest.max;
    }
    return updatedAt || this.nowMs();
  }

  getPromptFiles(): Partial<Record<SystemFileName, string>> {
    const result: Partial<Record<SystemFileName, string>> = {};
    for (const name of SYSTEM_FILE_PROMPT_NAMES) {
      const content = this.getCoreContentSync(name).trim();
      if (content.length > 0) result[name] = content;
    }
    return result;
  }

  async list(options?: { recursive?: boolean }): Promise<SystemFilesListResponse> {
    const files = SYSTEM_FILE_DEFINITIONS.map((def) =>
      buildCoreFileEntry(def.name, this.getCoreContentSync(def.name), this.coreUpdatedAtMs(def.name)),
    );
    const workspaceEntries = await (options?.recursive
      ? listRecursiveSandboxWorkspaceEntries(this.sandboxClient)
      : listSandboxWorkspaceEntries(this.sandboxClient));
    return { files: [...files, ...workspaceEntries] };
  }

  private coreContentResponse(name: SystemFileName): SystemFileContentResponse {
    return buildCoreContentResponse(name, this.getCoreContentSync(name), this.coreUpdatedAtMs(name));
  }

  async getContent(filePath: string): Promise<SystemFileContentResponse> {
    const normalized = requireSystemFilePath(filePath);
    if (isSystemFileName(normalized)) return this.coreContentResponse(normalized);
    return readSandboxWorkspaceContent(this.sandboxClient, normalized);
  }

  async saveContent(filePath: string, content: string): Promise<SystemFileContentResponse> {
    const normalized = requireSystemFilePath(filePath);
    if (isSystemFileName(normalized)) {
      if (normalized === "MEMORY.md" && this.memory) {
        this.syncingMemoryMd = true;
        try {
          this.memory.importMarkdown(content, { replace: true });
        } finally {
          this.syncingMemoryMd = false;
        }
        const canonical = this.memory.exportMarkdown();
        this.writeRow(normalized, canonical, this.nowMs());
        await this.enqueueSandboxMemoryWrite(canonical);
        const saved = this.coreContentResponse(normalized);
        this.emitUpdated(saved);
        return saved;
      }
      if (normalized === "SOUL.md") this.assistant?.updateSoul(content);
      this.writeRow(normalized, content, this.nowMs());
      const saved = this.coreContentResponse(normalized);
      this.emitUpdated(saved);
      return saved;
    }
    const saved = await writeSandboxWorkspaceContent(this.sandboxClient, normalized, content);
    this.emitUpdated(saved);
    return saved;
  }
}
