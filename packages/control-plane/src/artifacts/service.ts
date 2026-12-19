import { randomUUID } from "node:crypto";
import path from "node:path";
import { asc, desc, eq } from "drizzle-orm";
import {
  MAX_ARTIFACT_FILE_NAME_LENGTH,
  MAX_ARTIFACT_TITLE_LENGTH,
  artifactKindForFileName,
  isArtifactKind,
  mimeTypeForFileName,
  normalizeMimeType,
  type ArtifactDto,
  type ArtifactKind,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { artifacts } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import { mapSandboxError } from "../sandbox/errors.js";

type ArtifactRow = typeof artifacts.$inferSelect;

export interface ArtifactServiceOptions {
  db: MuseDatabase;
  sandboxClient: SandboxClientLike;
  realtime?: RealtimeHub;
  clock?: () => Date;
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

function isEditableArtifactMime(mimeType: string): boolean {
  const mime = normalizeMimeType(mimeType);
  return (
    mime === "text/html" ||
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml"
  );
}

function toDto(row: ArtifactRow): ArtifactDto {
  const kind = isArtifactKind(row.kind)
    ? row.kind
    : artifactKindForFileName(row.fileName, row.mimeType);
  return {
    id: row.id,
    title: row.title,
    fileName: row.fileName,
    kind,
    mimeType: row.mimeType,
    size: row.size,
    threadId: row.threadId,
    runId: row.runId,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

function normalizeSourcePath(raw: string): string {
  if (typeof raw !== "string") {
    throw new AppError(
      400,
      "INVALID_ARTIFACT_PATH",
      "Artifact source path must be a string",
    );
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new AppError(
      400,
      "INVALID_ARTIFACT_PATH",
      "Artifact source path is invalid",
    );
  }
  const normalized = path.posix.normalize(trimmed.replace(/\\/g, "/"));
  if (
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/")
  ) {
    throw new AppError(
      400,
      "INVALID_ARTIFACT_PATH",
      "Artifact source path must stay inside the Sandbox workspace",
    );
  }
  return normalized;
}

function normalizeFileName(sourcePath: string): string {
  const base = path.posix.basename(sourcePath).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!base || base === "." || base === "..") {
    throw new AppError(
      400,
      "INVALID_ARTIFACT_PATH",
      "Artifact source path must name a file",
    );
  }
  return base.slice(0, MAX_ARTIFACT_FILE_NAME_LENGTH);
}

function normalizeTitle(title: string | undefined, fallback: string): string {
  const trimmed = title?.trim();
  const resolved = trimmed && trimmed.length > 0 ? trimmed : fallback;
  return resolved.slice(0, MAX_ARTIFACT_TITLE_LENGTH);
}

export class ArtifactService {
  private readonly db: MuseDatabase;
  private readonly sandbox: SandboxClientLike;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;

  constructor(options: ArtifactServiceOptions) {
    this.db = options.db;
    this.sandbox = options.sandboxClient;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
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

    const dto = toDto(row);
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
    return rows
      .map(toDto)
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
    return toDto(this.getRow(artifactId));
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
        artifact: toDto(row),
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
    const dto = toDto(updated ?? row);
    this.realtime?.broadcast({
      type: "artifact.updated",
      threadId: dto.threadId,
      artifact: dto,
    });
    return dto;
  }

  async delete(artifactId: string): Promise<void> {
    const row = this.getRow(artifactId);
    try {
      await this.sandbox.deleteArtifact(row.storagePath);
    } catch (error) {
      throw mapSandboxError(error);
    }
    this.db.delete(artifacts).where(eq(artifacts.id, artifactId)).run();
    this.realtime?.broadcast({
      type: "artifact.deleted",
      threadId: row.threadId,
      artifactId,
    });
  }
}
