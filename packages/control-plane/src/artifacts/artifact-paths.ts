import path from "node:path";
import {
  MAX_ARTIFACT_FILE_NAME_LENGTH,
  MAX_ARTIFACT_TITLE_LENGTH,
  artifactKindForFileName,
  isArtifactKind,
  normalizeMimeType,
  type ArtifactDto,
} from "@muse/shared";
import { artifacts } from "../db/schema.js";
import { AppError } from "../errors.js";

export type ArtifactRow = typeof artifacts.$inferSelect;

export interface BrowserScreenshotPaths {
  exact: Set<string>;
  names: Set<string>;
}

export function isEditableArtifactMime(mimeType: string): boolean {
  const mime = normalizeMimeType(mimeType);
  return (
    mime === "text/html" ||
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml"
  );
}

export function normalizeBrowserPath(raw: string): string {
  return path.posix.normalize(raw.trim().replace(/\\/g, "/"));
}

export function screenshotPathFromStepOutput(output: string | null): string | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const candidate = (parsed as { path?: unknown }).path;
    if (typeof candidate !== "string" || !candidate.trim()) return null;
    const normalized = normalizeBrowserPath(candidate);
    if (!normalized || normalized === ".") return null;
    return normalized;
  } catch {
    return null;
  }
}

export function pathBaseNameLower(value: string): string {
  return path.posix.basename(value.replace(/\\/g, "/")).toLowerCase();
}

export function isBrowserScreenshotArtifact(
  row: ArtifactRow,
  paths: Map<string, BrowserScreenshotPaths>,
): boolean {
  if (!row.runId) return false;
  const bucket = paths.get(row.runId);
  if (!bucket) return false;
  if (row.sourcePath) {
    return bucket.exact.has(normalizeBrowserPath(row.sourcePath));
  }
  // Historical rows predate source_path; fall back to the published fileName.
  return bucket.names.has(pathBaseNameLower(row.fileName));
}

export function collectBrowserScreenshotPaths(
  rows: ReadonlyArray<{
    runId: string;
    toolName: string | null;
    output: string | null;
  }>,
): Map<string, BrowserScreenshotPaths> {
  const map = new Map<string, BrowserScreenshotPaths>();
  for (const row of rows) {
    if (row.toolName !== "browser_screenshot") continue;
    const screenshotPath = screenshotPathFromStepOutput(row.output);
    if (!screenshotPath) continue;
    let bucket = map.get(row.runId);
    if (!bucket) {
      bucket = { exact: new Set<string>(), names: new Set<string>() };
      map.set(row.runId, bucket);
    }
    bucket.exact.add(screenshotPath);
    bucket.names.add(pathBaseNameLower(screenshotPath));
  }
  return map;
}


export function toArtifactDto(
  row: ArtifactRow,
  screenshotPaths: Map<string, BrowserScreenshotPaths>,
): ArtifactDto {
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
    browserScreenshot: isBrowserScreenshotArtifact(row, screenshotPaths),
  };
}

export function normalizeSourcePath(raw: string): string {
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

export function normalizeFileName(sourcePath: string): string {
  const base = path.posix
    .basename(sourcePath)
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  if (!base || base === "." || base === "..") {
    throw new AppError(
      400,
      "INVALID_ARTIFACT_PATH",
      "Artifact source path must name a file",
    );
  }
  return base.slice(0, MAX_ARTIFACT_FILE_NAME_LENGTH);
}

export function normalizeTitle(title: string | undefined, fallback: string): string {
  const trimmed = title?.trim();
  const resolved = trimmed && trimmed.length > 0 ? trimmed : fallback;
  return resolved.slice(0, MAX_ARTIFACT_TITLE_LENGTH);
}
