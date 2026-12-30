import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { normalizeMimeType, SPACE_ICON_IDS } from "@muse/shared";

export interface SpaceMetadataRecord {
  pinned?: boolean;
  icon?: SpaceIconId;
  updatedAt?: string;
  lastOpenedAt?: string;
}

export interface SpaceMetadataPatch {
  pinned?: boolean;
  icon?: SpaceIconId | null;
  updatedAt?: string;
  lastOpenedAt?: string;
}

const VALID_ICON_SET = new Set<string>(SPACE_ICON_IDS);

function isHtmlSpaceDto(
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
 * `updatedAt`, `lastOpenedAt`) stored at `<dataDir>/space-metadata.json`
 * (outside `space-states/` to prevent artifact-id namespace collisions).
 * Writes atomically before updating in-memory state so disk failures never
 * diverge memory from storage; supports pure in-memory mode when `dataDir`
 * is omitted (isolated unit tests).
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
    if (patch.updatedAt !== undefined) next.updatedAt = patch.updatedAt;
    if (patch.lastOpenedAt !== undefined) next.lastOpenedAt = patch.lastOpenedAt;
    const nextMap = { ...this.map, [artifactId]: next };
    this.persist(nextMap);
    this.map = nextMap;
    return next;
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
