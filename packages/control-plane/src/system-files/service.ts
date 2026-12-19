import { eq, sql } from "drizzle-orm";
import {
  SYSTEM_FILE_DEFINITIONS,
  SYSTEM_FILE_PROMPT_NAMES,
  isSystemFileName,
  systemFileDescription,
  type SystemFileContentResponse,
  type SystemFileEntryDto,
  type SystemFilesListResponse,
  type SystemFileName,
} from "@muse/shared";
import type { AssistantService } from "../assistant/service.js";
import type { MuseDatabase } from "../db/client.js";
import { memories, systemFiles } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { MemoryService } from "../memory/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import {
  detectFileKind,
  readSandboxFileBytes,
} from "../sandbox/files.js";

type SystemFileRow = typeof systemFiles.$inferSelect;

export interface SystemFilesServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
  sandboxClient?: SandboxClientLike;
  assistant?: AssistantService;
  memory?: MemoryService;
  realtime?: Pick<RealtimeHub, "broadcast">;
}

function baseName(filePath: string): string {
  return filePath.replace(/\\/g, "/").split("/").pop() || filePath;
}

export class SystemFilesService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly sandboxClient?: SandboxClientLike;
  private readonly assistant?: AssistantService;
  private readonly memory?: MemoryService;
  private readonly realtime?: Pick<RealtimeHub, "broadcast">;

  constructor(options: SystemFilesServiceOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
    this.sandboxClient = options.sandboxClient;
    this.assistant = options.assistant;
    this.memory = options.memory;
    this.realtime = options.realtime;
    this.ensureCoreRows();
  }

  private emitUpdated(file: {
    name: string;
    path: string;
    updatedAt: string | null;
    isCore: boolean;
  }): void {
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
    return this.db
      .select()
      .from(systemFiles)
      .where(eq(systemFiles.path, filePath))
      .get();
  }

  private writeRow(filePath: string, content: string, now: number): void {
    this.db
      .insert(systemFiles)
      .values({
        path: filePath,
        content,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: systemFiles.path,
        set: { content, updatedAt: now },
      })
      .run();
  }

  private initialCoreContent(name: SystemFileName): string {
    if (name === "SOUL.md" && this.assistant) {
      return this.assistant.getSoulMarkdown();
    }
    if (name === "MEMORY.md" && this.memory) {
      return this.memory.exportMarkdown();
    }
    return "";
  }

  private ensureCoreRows(): void {
    const now = this.nowMs();
    for (const definition of SYSTEM_FILE_DEFINITIONS) {
      const existing = this.getRow(definition.name);
      if (!existing) {
        this.writeRow(
          definition.name,
          this.initialCoreContent(definition.name),
          now,
        );
        continue;
      }
      if (definition.name === "SOUL.md") {
        const assistantSoul = this.assistant?.getSoulMarkdown() ?? "";
        if (assistantSoul.trim().length > 0) {
          if (existing.content !== assistantSoul) {
            this.writeRow("SOUL.md", assistantSoul, now);
          }
        } else if (
          existing.content.trim().length > 0 &&
          this.assistant
        ) {
          this.assistant.updateSoul(existing.content);
        }
      }
    }
  }

  /**
   * Mirrors the Assistant Profile SOUL markdown into the SOUL.md System File
   * row so both surfaces always expose the same content.
   */
  syncSoulFromAssistant(): void {
    if (!this.assistant) return;
    const soul = this.assistant.getSoulMarkdown();
    const existing = this.getRow("SOUL.md");
    if (!existing || existing.content !== soul) {
      const updatedAt = this.nowMs();
      this.writeRow("SOUL.md", soul, updatedAt);
      this.emitUpdated({
        name: "SOUL.md",
        path: "SOUL.md",
        updatedAt: new Date(updatedAt).toISOString(),
        isCore: true,
      });
    }
  }

  getCoreContentSync(name: SystemFileName): string {
    if (name === "SOUL.md" && this.assistant) {
      return this.assistant.getSoulMarkdown();
    }
    if (name === "MEMORY.md" && this.memory) {
      return this.memory.exportMarkdown();
    }
    return this.getRow(name)?.content ?? "";
  }

  private coreUpdatedAtMs(name: SystemFileName): number {
    const row = this.getRow(name);
    let updatedAt = row?.updatedAt ?? 0;
    if (name === "MEMORY.md") {
      const latest = this.db
        .select({ max: sql<number | null>`max(${memories.updatedAt})` })
        .from(memories)
        .get();
      if (typeof latest?.max === "number" && latest.max > updatedAt) {
        updatedAt = latest.max;
      }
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

  private async listWorkspaceEntries(): Promise<SystemFileEntryDto[]> {
    if (!this.sandboxClient?.isConfigured()) return [];
    let listing;
    try {
      listing = await this.sandboxClient.listDirectory(".");
    } catch {
      return [];
    }
    const entries: SystemFileEntryDto[] = [];
    for (const entry of listing.entries) {
      if (entry.kind === "file" && isSystemFileName(entry.name)) continue;
      const isDirectory = entry.kind === "directory";
      entries.push({
        name: entry.name,
        path: entry.name,
        kind: isDirectory ? "directory" : "file",
        size: isDirectory ? null : entry.size,
        updatedAt: null,
        description: isDirectory ? "Sandbox 工作区目录" : null,
        editable: !isDirectory,
        isCore: false,
      });
    }
    return entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async list(): Promise<SystemFilesListResponse> {
    const files: SystemFileEntryDto[] = SYSTEM_FILE_DEFINITIONS.map(
      (definition) => {
        const content = this.getCoreContentSync(definition.name);
        return {
          name: definition.name,
          path: definition.name,
          kind: "file",
          size: Buffer.byteLength(content, "utf8"),
          updatedAt: new Date(
            this.coreUpdatedAtMs(definition.name),
          ).toISOString(),
          description: descriptionOrNull(definition.name),
          editable: true,
          isCore: true,
        };
      },
    );
    const workspaceEntries = await this.listWorkspaceEntries();
    return { files: [...files, ...workspaceEntries] };
  }

  private async coreContentResponse(
    name: SystemFileName,
  ): Promise<SystemFileContentResponse> {
    const content = this.getCoreContentSync(name);
    const bytes = Buffer.from(content, "utf8");
    return {
      name,
      path: name,
      kind: "file",
      content,
      isBinary: false,
      mimeType: "text/markdown",
      size: bytes.byteLength,
      truncated: false,
      updatedAt: new Date(this.coreUpdatedAtMs(name)).toISOString(),
      description: descriptionOrNull(name),
      editable: true,
      isCore: true,
    };
  }

  async getContent(filePath: string): Promise<SystemFileContentResponse> {
    const normalized = filePath.trim();
    if (!normalized) {
      throw new AppError(400, "VALIDATION_ERROR", "Path is required");
    }
    if (isSystemFileName(normalized)) {
      return this.coreContentResponse(normalized);
    }
    if (!this.sandboxClient?.isConfigured()) {
      throw new AppError(
        404,
        "SYSTEM_FILE_NOT_FOUND",
        `System File ${normalized} was not found`,
      );
    }
    const file = await readSandboxFileBytes(this.sandboxClient, normalized);
    const detected = detectFileKind(file.path, file.bytes);
    return {
      name: baseName(file.path),
      path: file.path,
      kind: "file",
      content: detected.isBinary ? "" : file.bytes.toString("utf8"),
      isBinary: detected.isBinary,
      mimeType: detected.mimeType,
      size: file.size,
      truncated: file.truncated,
      updatedAt: null,
      description: null,
      editable: !detected.isBinary,
      isCore: false,
    };
  }

  async saveContent(
    filePath: string,
    content: string,
  ): Promise<SystemFileContentResponse> {
    const normalized = filePath.trim();
    if (!normalized) {
      throw new AppError(400, "VALIDATION_ERROR", "Path is required");
    }
    if (isSystemFileName(normalized)) {
      if (normalized === "SOUL.md") {
        this.assistant?.updateSoul(content);
        this.writeRow(normalized, content, this.nowMs());
        const saved = await this.coreContentResponse(normalized);
        this.emitUpdated(saved);
        return saved;
      }
      if (normalized === "MEMORY.md") {
        if (this.memory) {
          this.memory.importMarkdown(content, { replace: true });
        }
        this.writeRow(normalized, content, this.nowMs());
        const saved = await this.coreContentResponse(normalized);
        this.emitUpdated(saved);
        return saved;
      }
      this.writeRow(normalized, content, this.nowMs());
      const saved = await this.coreContentResponse(normalized);
      this.emitUpdated(saved);
      return saved;
    }
    if (!this.sandboxClient?.isConfigured()) {
      throw new AppError(
        503,
        "SANDBOX_NOT_CONFIGURED",
        "Sandbox is not configured",
      );
    }
    await this.sandboxClient.writeFile(normalized, content);
    const saved = await this.getContent(normalized);
    this.emitUpdated(saved);
    return saved;
  }
}

function descriptionOrNull(name: SystemFileName): string | null {
  const description = systemFileDescription(name);
  return description.length > 0 ? description : null;
}
