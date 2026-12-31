import { z } from "zod";

export const SPACE_RUNTIME_KINDS = ["static", "fullstack"] as const;
export type SpaceRuntimeKind = (typeof SPACE_RUNTIME_KINDS)[number];

export const MAX_SPACE_ACTION_NAME_LENGTH = 80;
export const SPACE_ACTION_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/;

export const spaceActionDeclarationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(MAX_SPACE_ACTION_NAME_LENGTH)
    .regex(
      SPACE_ACTION_NAME_RE,
      "Action name must start with a letter and contain only letters, digits, _ or -",
    ),
  description: z.string().trim().min(1).max(400),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
});

export type SpaceActionDeclarationDto = z.infer<
  typeof spaceActionDeclarationSchema
>;

export const ARTIFACT_KINDS = [
  "markdown",
  "image",
  "audio",
  "video",
  "pdf",
  "csv",
  "code",
  "other",
] as const;

export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const MAX_ARTIFACT_TITLE_LENGTH = 200;
export const MAX_ARTIFACT_FILE_NAME_LENGTH = 255;
export const MAX_ARTIFACT_BYTES = 25 * 1024 * 1024;

export const SPACE_ICON_IDS = [
  "globe",
  "chart",
  "checklist",
  "calendar",
  "wallet",
  "sparkles",
  "book",
  "compass",
  "home",
  "rocket",
  "heart",
  "layers",
] as const;

export type SpaceIconId = (typeof SPACE_ICON_IDS)[number];

export interface ArtifactDto {
  id: string;
  title: string;
  fileName: string;
  kind: ArtifactKind;
  mimeType: string;
  size: number;
  threadId: string | null;
  runId: string | null;
  createdAt: string;
  updatedAt?: string;
  lastOpenedAt?: string | null;
  pinned?: boolean;
  sortOrder?: number;
  icon?: SpaceIconId | null;
  runtimeKind?: SpaceRuntimeKind;
  actions?: SpaceActionDeclarationDto[];
  /** True when this Artifact was published from a browser_screenshot file. */
  browserScreenshot?: boolean;
}

export interface ArtifactListResponse {
  artifacts: ArtifactDto[];
}

export interface ArtifactResponse {
  artifact: ArtifactDto;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  mdx: "text/markdown",
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
  xml: "application/xml",
  yaml: "text/yaml",
  yml: "text/yaml",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  ts: "text/x-typescript",
  tsx: "text/x-typescript",
  jsx: "text/javascript",
  py: "text/x-python",
  rb: "text/x-ruby",
  go: "text/x-go",
  rs: "text/x-rust",
  java: "text/x-java",
  c: "text/x-c",
  h: "text/x-c",
  cpp: "text/x-c++",
  cs: "text/x-csharp",
  php: "text/x-php",
  sh: "text/x-shellscript",
  sql: "text/x-sql",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  pdf: "application/pdf",
};

const KIND_BY_EXTENSION: Record<string, ArtifactKind> = {
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  bmp: "image",
  svg: "image",
  mp3: "audio",
  wav: "audio",
  m4a: "audio",
  ogg: "audio",
  aac: "audio",
  flac: "audio",
  mp4: "video",
  webm: "video",
  mov: "video",
  pdf: "pdf",
  csv: "csv",
  tsv: "csv",
  txt: "code",
  log: "code",
  json: "code",
  html: "code",
  htm: "code",
  xml: "code",
  yaml: "code",
  yml: "code",
  css: "code",
  js: "code",
  mjs: "code",
  cjs: "code",
  ts: "code",
  tsx: "code",
  jsx: "code",
  py: "code",
  rb: "code",
  go: "code",
  rs: "code",
  java: "code",
  c: "code",
  h: "code",
  cpp: "code",
  cs: "code",
  php: "code",
  sh: "code",
  sql: "code",
};

function extensionOf(fileName: string): string {
  const base = fileName.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function mimeTypeForFileName(fileName: string): string {
  return MIME_BY_EXTENSION[extensionOf(fileName)] ?? "application/octet-stream";
}

export function normalizeMimeType(
  mimeType: string | null | undefined,
): string {
  return (mimeType ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
}

export function artifactKindForFileName(
  fileName: string,
  mimeType?: string | null,
): ArtifactKind {
  const byExtension = KIND_BY_EXTENSION[extensionOf(fileName)];
  if (byExtension) return byExtension;
  const mime = normalizeMimeType(mimeType);
  if (mime === "text/markdown") return "markdown";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf") return "pdf";
  if (mime === "text/csv") return "csv";
  if (mime.startsWith("text/") || mime === "application/json") return "code";
  return "other";
}

export function isArtifactKind(value: string): value is ArtifactKind {
  return (ARTIFACT_KINDS as readonly string[]).includes(value);
}

export const artifactListQuerySchema = z.object({
  kind: z.string().trim().optional(),
  q: z.string().trim().max(200).optional(),
});

export const MAX_SPACE_STATE_BYTES = 512 * 1024;

export const spaceStateUpdateRequestSchema = z.object({
  state: z.record(z.string(), z.unknown()),
});

export type SpaceStateUpdateRequest = z.infer<
  typeof spaceStateUpdateRequestSchema
>;

export const artifactMetadataUpdateRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_ARTIFACT_TITLE_LENGTH).optional(),
    pinned: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
    icon: z.enum(SPACE_ICON_IDS).nullable().optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.pinned !== undefined ||
      data.sortOrder !== undefined ||
      data.icon !== undefined,
    { message: "At least one of title, pinned, sortOrder, or icon is required" },
  );

export type ArtifactMetadataUpdateRequest = z.infer<
  typeof artifactMetadataUpdateRequestSchema
>;

export interface SpaceStateResponse {
  artifactId: string;
  state: Record<string, unknown>;
  updatedAt: string | null;
}

function finiteSortOrder(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Deterministic comparator for pinned HTML Spaces across Control Plane and Web:
 * finite numeric `sortOrder` ascending first, then `createdAt` timestamp
 * descending, then `id` ascending.
 */
export function comparePinnedSpaces(
  a: Pick<ArtifactDto, "id" | "sortOrder" | "createdAt">,
  b: Pick<ArtifactDto, "id" | "sortOrder" | "createdAt">,
): number {
  const aOrder = finiteSortOrder(a.sortOrder);
  const bOrder = finiteSortOrder(b.sortOrder);
  if (aOrder !== null && bOrder !== null && aOrder !== bOrder) {
    return aOrder - bOrder;
  }
  if ((aOrder !== null) !== (bOrder !== null)) {
    return aOrder !== null ? -1 : 1;
  }
  const aCreated = Date.parse(a.createdAt);
  const bCreated = Date.parse(b.createdAt);
  if (Number.isFinite(aCreated) && Number.isFinite(bCreated)) {
    if (aCreated !== bCreated) return bCreated - aCreated;
  } else if (Number.isFinite(aCreated) !== Number.isFinite(bCreated)) {
    return Number.isFinite(aCreated) ? -1 : 1;
  } else {
    const rawDiff = b.createdAt.localeCompare(a.createdAt);
    if (rawDiff !== 0) return rawDiff;
  }
  return a.id.localeCompare(b.id);
}
