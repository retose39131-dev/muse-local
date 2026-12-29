import {
  isSystemFileName,
  systemFileDescription,
  type SystemFileContentResponse,
  type SystemFileEntryDto,
  type SystemFileName,
} from "@muse/shared";
import { AppError } from "../errors.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import {
  detectFileKind,
  readSandboxFileBytes,
} from "../sandbox/files.js";

function baseName(filePath: string): string {
  return filePath.replace(/\\/g, "/").split("/").pop() || filePath;
}

function descriptionOrNull(name: SystemFileName): string | null {
  const description = systemFileDescription(name);
  return description.length > 0 ? description : null;
}

export function requireSystemFilePath(filePath: string): string {
  const normalized = filePath.trim();
  if (!normalized) {
    throw new AppError(400, "VALIDATION_ERROR", "Path is required");
  }
  return normalized;
}

export function buildCoreFileEntry(
  name: SystemFileName,
  content: string,
  updatedAtMs: number,
): SystemFileEntryDto {
  return {
    name,
    path: name,
    kind: "file",
    size: Buffer.byteLength(content, "utf8"),
    updatedAt: new Date(updatedAtMs).toISOString(),
    description: descriptionOrNull(name),
    editable: true,
    isCore: true,
  };
}

export function buildCoreContentResponse(
  name: SystemFileName,
  content: string,
  updatedAtMs: number,
): SystemFileContentResponse {
  return {
    name,
    path: name,
    kind: "file",
    content,
    isBinary: false,
    mimeType: "text/markdown",
    size: Buffer.byteLength(content, "utf8"),
    truncated: false,
    updatedAt: new Date(updatedAtMs).toISOString(),
    description: descriptionOrNull(name),
    editable: true,
    isCore: true,
  };
}

export async function listSandboxWorkspaceEntries(
  sandboxClient?: SandboxClientLike,
): Promise<SystemFileEntryDto[]> {
  if (!sandboxClient?.isConfigured()) return [];
  let listing;
  try {
    listing = await sandboxClient.listDirectory(".");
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
      description: isDirectory ? "Sandbox workspace directory" : null,
      editable: !isDirectory,
      isCore: false,
    });
  }
  return entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export async function readSandboxWorkspaceContent(
  sandboxClient: SandboxClientLike | undefined,
  filePath: string,
): Promise<SystemFileContentResponse> {
  if (!sandboxClient?.isConfigured()) {
    throw new AppError(
      404,
      "SYSTEM_FILE_NOT_FOUND",
      `System File ${filePath} was not found`,
    );
  }
  const file = await readSandboxFileBytes(sandboxClient, filePath);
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

export async function writeSandboxWorkspaceContent(
  sandboxClient: SandboxClientLike | undefined,
  filePath: string,
  content: string,
): Promise<SystemFileContentResponse> {
  if (!sandboxClient?.isConfigured()) {
    throw new AppError(
      503,
      "SANDBOX_NOT_CONFIGURED",
      "Sandbox is not configured",
    );
  }
  await sandboxClient.writeFile(filePath, content);
  return readSandboxWorkspaceContent(sandboxClient, filePath);
}
