import type { Stats } from "node:fs";
import { lstat, mkdir, readdir, realpath, rm, stat } from "node:fs/promises";
import path from "node:path";

export class SandboxWorkspaceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "SandboxWorkspaceError";
    this.code = code;
    this.status = status;
  }
}

export interface ResolvedWorkspacePath {
  absolute: string;
  relative: string;
  realRoot: string;
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

export function isDirectoryError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EISDIR"
  );
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw error;
  }
}

export async function statExisting(
  absolute: string,
  notFoundMessage: string,
): Promise<Stats> {
  try {
    return await stat(absolute);
  } catch (error) {
    if (isNotFoundError(error)) {
      throw new SandboxWorkspaceError("NOT_FOUND", notFoundMessage, 404);
    }
    throw error;
  }
}

export async function lstatExisting(
  absolute: string,
  notFoundMessage: string,
): Promise<Stats> {
  try {
    return await lstat(absolute);
  } catch (error) {
    if (isNotFoundError(error)) {
      throw new SandboxWorkspaceError("NOT_FOUND", notFoundMessage, 404);
    }
    throw error;
  }
}

export function requireRegularFile(
  info: Stats,
  relative: string,
  message = `Path "${relative}" is not a regular file`,
): void {
  if (!info.isFile()) {
    throw new SandboxWorkspaceError("NOT_A_FILE", message, 400);
  }
}

export function requireDirectory(info: Stats, relative: string): void {
  if (!info.isDirectory()) {
    throw new SandboxWorkspaceError(
      "NOT_A_DIRECTORY",
      `Path "${relative}" is not a directory`,
      400,
    );
  }
}

export function normalizeRelativePath(input: string): string {
  if (typeof input !== "string") {
    throw new SandboxWorkspaceError(
      "INVALID_PATH",
      "Workspace path must be a string",
      400,
    );
  }
  const raw = input.trim();
  if (raw.length === 0) {
    throw new SandboxWorkspaceError(
      "INVALID_PATH",
      "Workspace path must not be empty",
      400,
    );
  }
  if (raw.includes("\0")) {
    throw new SandboxWorkspaceError(
      "INVALID_PATH",
      "Workspace path contains a null byte",
      400,
    );
  }
  if (path.isAbsolute(raw)) {
    throw new SandboxWorkspaceError(
      "PATH_ESCAPE",
      "Absolute paths are outside the Sandbox workspace boundary",
      403,
    );
  }
  return raw;
}

export async function ensureWorkspaceRoot(root: string): Promise<string> {
  const resolved = path.resolve(root);
  await mkdir(resolved, { recursive: true });
  return realpath(resolved);
}

export async function resolveSafeWorkspacePath(
  rootInput: string,
  input: string,
): Promise<ResolvedWorkspacePath> {
  const root = path.resolve(rootInput);
  const raw = normalizeRelativePath(input);
  const realRoot = await ensureWorkspaceRoot(root);
  const absolute = path.resolve(root, raw);
  if (
    absolute !== root &&
    !absolute.startsWith(`${root}${path.sep}`)
  ) {
    throw new SandboxWorkspaceError(
      "PATH_ESCAPE",
      `Path "${input}" escapes the Sandbox workspace root`,
      403,
    );
  }
  if (absolute === root) {
    return { absolute, relative: ".", realRoot };
  }

  let probe = absolute;
  while (!(await pathExists(probe))) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }

  let realProbe: string;
  try {
    realProbe = await realpath(probe);
  } catch {
    throw new SandboxWorkspaceError(
      "PATH_ESCAPE",
      `Path "${input}" cannot be resolved inside the Sandbox workspace`,
      403,
    );
  }
  if (
    realProbe !== realRoot &&
    !realProbe.startsWith(`${realRoot}${path.sep}`)
  ) {
    throw new SandboxWorkspaceError(
      "PATH_ESCAPE",
      `Path "${input}" escapes the Sandbox workspace root (symlink)`,
      403,
    );
  }

  const relative = path.relative(root, absolute).split(path.sep).join("/");
  return { absolute, relative: relative || ".", realRoot };
}

export function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\.\//, "");
  let regex = "^";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index]!;
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        index += 1;
        if (normalized[index + 1] === "/") {
          index += 1;
          regex += "(?:.*/)?";
        } else {
          regex += ".*";
        }
      } else {
        regex += "[^/]*";
      }
    } else if (char === "?") {
      regex += "[^/]";
    } else if ("\\^$+?.()|{}[]".includes(char)) {
      regex += `\\${char}`;
    } else {
      regex += char;
    }
  }
  regex += "$";
  return new RegExp(regex);
}

export async function clearDirectoryContents(
  directory: string,
  preserved: string[] = [],
): Promise<void> {
  await mkdir(directory, { recursive: true });
  const entries = await readdir(directory);
  for (const entry of entries) {
    const target = path.resolve(directory, entry);
    const isPreserved = preserved.some(
      (keep) => target === keep || keep.startsWith(`${target}${path.sep}`),
    );
    if (isPreserved) continue;
    await rm(target, { recursive: true, force: true });
  }
}
