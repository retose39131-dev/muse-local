import { randomUUID } from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import {
  artifactKindForFileName,
  mimeTypeForFileName,
  type ArtifactDto,
  type ArtifactKind,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { artifacts } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import { mapSandboxError } from "../sandbox/errors.js";
import {
  isEditableArtifactMime,
  normalizeFileName,
  normalizeSourcePath,
  normalizeTitle,
  toArtifactDto,
  type ArtifactRow,
} from "./artifact-paths.js";
import { loadBrowserScreenshotPaths } from "./artifact-screenshot-loader.js";

export {
  isBrowserScreenshotArtifact, isEditableArtifactMime, normalizeBrowserPath,
  normalizeFileName, normalizeSourcePath, normalizeTitle, pathBaseNameLower,
  screenshotPathFromStepOutput, type ArtifactRow, type BrowserScreenshotPaths,
} from "./artifact-paths.js";

export interface ArtifactServiceOptions {
  db: MuseDatabase;
  sandboxClient: SandboxClientLike;
  realtime?: RealtimeHub;
  clock?: () => Date;
  onDeleted?: (artifactId: string) => Promise<void> | void;
}

export interface PublishArtifactInput {
  path: string;
  title?: string;
  threadId: string;
  runId: string;
  signal?: AbortSignal;
}

export interface ArtifactListFilter {
  kind?: ArtifactKind;
  q?: string;
  threadId?: string;
}

export interface ArtifactContent {
  artifact: ArtifactDto;
  bytes: Buffer;
}

export interface UpdateArtifactInput {
  title?: string;
  content?: string;
  signal?: AbortSignal;
}

export class ArtifactService {
  private readonly db: MuseDatabase;
  private readonly sandbox: SandboxClientLike;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;
  private readonly onDeleted?: (artifactId: string) => Promise<void> | void;

  constructor(options: ArtifactServiceOptions) {
    this.db = options.db;
    this.sandbox = options.sandboxClient;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    this.onDeleted = options.onDeleted;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getRow(artifactId: string): ArtifactRow {
    const row = this.db
      .select()
      .from(artifacts)
      .where(eq(artifacts.id, artifactId))
      .get();
    if (!row) {
      throw new AppError(
        404,
        "ARTIFACT_NOT_FOUND",
        `Artifact ${artifactId} was not found`,
      );
    }
    return row;
  }

  async publish(input: PublishArtifactInput): Promise<ArtifactDto> {
    const sourcePath = normalizeSourcePath(input.path);
    const fileName = normalizeFileName(sourcePath);
    const title = normalizeTitle(input.title, fileName);
    const mimeType = mimeTypeForFileName(fileName);
    const kind = artifactKindForFileName(fileName, mimeType);
    const id = randomUUID();

    let size: number;
    try {
      const published = await this.sandbox.publishArtifact(id, sourcePath, {
        signal: input.signal,
      });
      size = published.size;
    } catch (error) {
      throw mapSandboxError(error);
    }

    const now = this.nowMs();
    let row: ArtifactRow;
    try {
      row = this.db
        .insert(artifacts)
        .values({
          id,
          title,
          fileName,
          sourcePath,
          storagePath: id,
          kind,
          mimeType,
          size,
          threadId: input.threadId,
          runId: input.runId,
          createdAt: now,
        })
        .returning()
        .get();
    } catch (error) {
      try {
        await this.sandbox.deleteArtifact(id);
      } catch {
        // Best-effort cleanup of a partially published Artifact.
      }
      throw error;
    }

    const dto = toArtifactDto(
      row,
      loadBrowserScreenshotPaths(this.db, [row.runId]),
    );
    this.realtime?.broadcast({
      type: "artifact.published",
      threadId: dto.threadId,
      artifact: dto,
    });
    return dto;
  }

  list(filter: ArtifactListFilter = {}): ArtifactDto[] {
    const rows = filter.threadId
      ? this.db
          .select()
          .from(artifacts)
          .where(eq(artifacts.threadId, filter.threadId))
          .orderBy(desc(artifacts.createdAt), asc(artifacts.id))
          .all()
      : this.db
          .select()
          .from(artifacts)
          .orderBy(desc(artifacts.createdAt), asc(artifacts.id))
          .all();
    const needle = filter.q?.trim().toLowerCase() ?? "";
    const screenshotPaths = loadBrowserScreenshotPaths(
      this.db,
      rows.map((row) => row.runId),
    );
    return rows
      .map((row) => toArtifactDto(row, screenshotPaths))
      .filter((artifact) => {
        if (filter.kind && artifact.kind !== filter.kind) return false;
        if (!needle) return true;
        return (
          artifact.title.toLowerCase().includes(needle) ||
          artifact.fileName.toLowerCase().includes(needle)
        );
      });
  }

  get(artifactId: string): ArtifactDto {
    const row = this.getRow(artifactId);
    return toArtifactDto(row, loadBrowserScreenshotPaths(this.db, [row.runId]));
  }

  async readContent(
    artifactId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<ArtifactContent> {
    const row = this.getRow(artifactId);
    try {
      const result = await this.sandbox.readArtifact(row.storagePath, {
        signal: options.signal,
      });
      return {
        artifact: toArtifactDto(
          row,
          loadBrowserScreenshotPaths(this.db, [row.runId]),
        ),
        bytes: Buffer.from(result.contentBase64, "base64"),
      };
    } catch (error) {
      throw mapSandboxError(error);
    }
  }

  async update(
    artifactId: string,
    input: UpdateArtifactInput,
  ): Promise<ArtifactDto> {
    const row = this.getRow(artifactId);
    const nextTitle =
      typeof input.title === "string" && input.title.trim().length > 0
        ? normalizeTitle(input.title, row.title)
        : row.title;
    const hasContent = typeof input.content === "string";
    if (nextTitle === row.title && !hasContent) {
      throw new AppError(
        400,
        "INVALID_ARGUMENTS",
        "At least one of title or content is required",
      );
    }
    let nextSize = row.size;
    if (hasContent) {
      if (!isEditableArtifactMime(row.mimeType)) {
        throw new AppError(
          400,
          "ARTIFACT_NOT_EDITABLE",
          `Artifact ${artifactId} (${row.mimeType}) cannot be updated as text`,
        );
      }
      if (input.content!.length === 0) {
        throw new AppError(
          400,
          "INVALID_ARGUMENTS",
          "Artifact content must not be empty",
        );
      }
      const updatePath = `artifact-updates/${row.id}-${randomUUID().slice(0, 8)}-${row.fileName}`;
      try {
        await this.sandbox.writeFile(updatePath, input.content!, {
          signal: input.signal,
        });
        const published = await this.sandbox.publishArtifact(
          row.storagePath,
          updatePath,
          { signal: input.signal },
        );
        nextSize = published.size;
      } catch (error) {
        throw mapSandboxError(error);
      } finally {
        if (typeof this.sandbox.deleteFile === "function") {
          try {
            await this.sandbox.deleteFile(updatePath);
          } catch {
            // Best-effort cleanup of the workspace update staging file.
          }
        }
      }
    }
    const updated = this.db
      .update(artifacts)
      .set({ title: nextTitle, size: nextSize })
      .where(eq(artifacts.id, row.id))
      .returning()
      .get();
    const dto = toArtifactDto(
      updated ?? row,
      loadBrowserScreenshotPaths(this.db, [row.runId]),
    );
    this.realtime?.broadcast({
      type: "artifact.updated",
      threadId: dto.threadId,
      artifact: dto,
    });
    return dto;
  }

  async delete(artifactId: string): Promise<void> {
    const row = this.getRow(artifactId);
    try { await this.sandbox.deleteArtifact(row.storagePath); }
    catch (error) { throw mapSandboxError(error); }
    this.db.delete(artifacts).where(eq(artifacts.id, artifactId)).run();
    await this.onDeleted?.(artifactId);
    this.realtime?.broadcast({ type: "artifact.deleted", threadId: row.threadId, artifactId });
  }
}
