import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { normalizeMimeType, SPACE_ICON_IDS } from "@muse/shared";
import { AppError } from "../errors.js";

export const MAX_SPACE_SORT_ORDER = 100_000;

export interface SpaceMetadataRecord {
  pinned?: boolean;
  icon?: SpaceIconId;
  sortOrder?: number;
  updatedAt?: string;
  lastOpenedAt?: string;
}

export interface SpaceMetadataPatch {
  pinned?: boolean;
  icon?: SpaceIconId | null;
  sortOrder?: number | null;
  updatedAt?: string;
  lastOpenedAt?: string;
}

const VALID_ICON_SET = new Set<string>(SPACE_ICON_IDS);

export function isValidSpaceSortOrder(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_SPACE_SORT_ORDER
  );
}

export function isHtmlSpaceDto(
  dto: Pick<ArtifactDto, "mimeType" | "fileName">,
): boolean {
  return (
    normalizeMimeType(dto.mimeType) === "text/html" ||
    /\.html?$/i.test(dto.fileName.trim())
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeRecord(raw: unknown): SpaceMetadataRecord | null {
  if (!isRecord(raw)) return null;
  const out: SpaceMetadataRecord = {};
  if (typeof raw.pinned === "boolean") out.pinned = raw.pinned;
  if (typeof raw.icon === "string" && VALID_ICON_SET.has(raw.icon)) {
    out.icon = raw.icon as SpaceIconId;
  }
  if (isValidSpaceSortOrder(raw.sortOrder)) {
    out.sortOrder = raw.sortOrder;
  }
  if (typeof raw.updatedAt === "string" && raw.updatedAt.trim()) {
    out.updatedAt = raw.updatedAt;
  }
  if (typeof raw.lastOpenedAt === "string" && raw.lastOpenedAt.trim()) {
    out.lastOpenedAt = raw.lastOpenedAt;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Sidecar JSON persistence for per-Space metadata (`pinned`, `icon`,
 * `sortOrder`, `updatedAt`, `lastOpenedAt`) stored at
 * `<dataDir>/space-metadata.json` (outside `space-states/` to prevent
 * artifact-id namespace collisions). Writes atomically before updating
 * in-memory state so disk failures never diverge memory from storage;
 * supports pure in-memory mode when `dataDir` is omitted (isolated unit tests).
 */
export class SpaceMetadataStore {
  private readonly filePath: string | null;
  private map: Record<string, SpaceMetadataRecord>;

  constructor(dataDir?: string) {
    this.filePath = dataDir ? join(dataDir, "space-metadata.json") : null;
    this.map = this.filePath ? this.loadFromDisk(this.filePath) : {};
  }

  get(artifactId: string): SpaceMetadataRecord | null {
    return this.map[artifactId] ?? null;
  }

  decorate(dto: ArtifactDto): ArtifactDto {
    const meta = this.map[dto.id];
    const isHtmlSpace = isHtmlSpaceDto(dto);
    if (!meta && !isHtmlSpace) return dto;
    const pinned = meta?.pinned ?? (isHtmlSpace ? true : undefined);
    return {
      ...dto,
      ...(pinned !== undefined ? { pinned } : {}),
      ...(meta?.icon !== undefined ? { icon: meta.icon } : {}),
      ...(meta?.sortOrder !== undefined ? { sortOrder: meta.sortOrder } : {}),
      ...(meta?.updatedAt !== undefined ? { updatedAt: meta.updatedAt } : {}),
      ...(meta?.lastOpenedAt !== undefined ? { lastOpenedAt: meta.lastOpenedAt } : {}),
    };
  }

  patch(
    artifactId: string,
    patch: SpaceMetadataPatch,
  ): SpaceMetadataRecord {
    const existing = this.map[artifactId] ?? {};
    const next: SpaceMetadataRecord = { ...existing };
    if (patch.pinned !== undefined) next.pinned = patch.pinned;
    if (patch.icon === null) delete next.icon;
    else if (patch.icon !== undefined) next.icon = patch.icon;
    if (patch.sortOrder === null) {
      delete next.sortOrder;
    } else if (patch.sortOrder !== undefined) {
      if (!isValidSpaceSortOrder(patch.sortOrder)) {
        throw new AppError(
          400,
          "INVALID_SORT_ORDER",
          `sortOrder must be an integer between 0 and ${MAX_SPACE_SORT_ORDER}`,
        );
      }
      next.sortOrder = patch.sortOrder;
    }
    if (patch.updatedAt !== undefined) next.updatedAt = patch.updatedAt;
    if (patch.lastOpenedAt !== undefined) next.lastOpenedAt = patch.lastOpenedAt;
    const nextMap = { ...this.map, [artifactId]: next };
    this.persist(nextMap);
    this.map = nextMap;
    return next;
  }

  reorder(orderedIds: readonly string[]): void {
    const uniqueIds: string[] = [];
    const seen = new Set<string>();
    for (const raw of orderedIds) {
      if (typeof raw !== "string") continue;
      const id = raw.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      uniqueIds.push(id);
    }
    if (uniqueIds.length === 0) return;
    if (uniqueIds.length - 1 > MAX_SPACE_SORT_ORDER) {
      throw new AppError(
        400,
        "INVALID_SORT_ORDER",
        `Cannot reorder more than ${MAX_SPACE_SORT_ORDER + 1} Spaces at once`,
      );
    }
    const nextMap: Record<string, SpaceMetadataRecord> = { ...this.map };
    for (let index = 0; index < uniqueIds.length; index += 1) {
      const id = uniqueIds[index]!;
      nextMap[id] = { ...(nextMap[id] ?? {}), sortOrder: index };
    }
    this.persist(nextMap);
    this.map = nextMap;
  }

  remove(artifactId: string): void {
    if (!(artifactId in this.map)) return;
    const nextMap = { ...this.map };
    delete nextMap[artifactId];
    this.persist(nextMap);
    this.map = nextMap;
  }

  private loadFromDisk(filePath: string): Record<string, SpaceMetadataRecord> {
    try {
      const raw = readFileSync(filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return {};
      const out: Record<string, SpaceMetadataRecord> = {};
      for (const [id, value] of Object.entries(parsed)) {
        const clean = sanitizeRecord(value);
        if (clean) out[id] = clean;
      }
      return out;
    } catch {
      return {};
    }
  }

  private persist(nextMap: Record<string, SpaceMetadataRecord>): void {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(nextMap, null, 2), "utf8");
    renameSync(tmp, this.filePath);
  }
}
