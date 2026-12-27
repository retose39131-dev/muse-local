import { spawn, type ChildProcess } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  SANDBOX_DEFAULT_COMMAND_TIMEOUT_MS,
  SANDBOX_MAX_COMMAND_OUTPUT_BYTES,
  SANDBOX_MAX_COMMAND_TIMEOUT_MS,
  SANDBOX_MAX_ARTIFACT_BYTES,
  SANDBOX_MAX_RAW_READ_BYTES,
  SANDBOX_MAX_READ_BYTES,
  SANDBOX_MAX_WRITE_BYTES,
  type SandboxArtifactDeleteResult,
  type SandboxArtifactPublishResult,
  type SandboxArtifactReadResult,
  type SandboxDeleteFileResult,
  type SandboxDirectoryEntry,
  type SandboxGlobResult,
  type SandboxListDirectoryResult,
  type SandboxMoveFileResult,
  type SandboxReadFileRawResult,
  type SandboxReadFileResult,
  type SandboxProxyAuth,
  type SandboxShellExecResult,
  type SandboxShellOptions as SharedSandboxShellOptions,
  type SandboxWorkspaceResetResult,
  type SandboxWriteFileResult,
} from "@muse/shared";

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

export interface SandboxWorkspaceOptions {
  root: string;
  artifactsRoot?: string;
  browserProfileRoot?: string;
  maxReadBytes?: number;
  maxRawReadBytes?: number;
  maxWriteBytes?: number;
  maxOutputBytes?: number;
  maxArtifactBytes?: number;
  defaultCommandTimeoutMs?: number;
  maxCommandTimeoutMs?: number;
}

export interface SandboxOperationOptions {
  signal?: AbortSignal;
}

export interface SandboxWriteOptions extends SandboxOperationOptions {
  encoding?: "utf8" | "base64";
}

export interface SandboxShellOptions
  extends SandboxOperationOptions, SharedSandboxShellOptions {}

export interface SandboxResetOptions extends SandboxOperationOptions {
  clearBrowserProfile?: boolean;
}

function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

function isDirectoryError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EISDIR"
  );
}

async function exists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "http_proxy",
  "HTTPS_PROXY",
  "https_proxy",
] as const;

function embedProxyCredentials(
  rawUrl: string,
  proxyAuth: SandboxProxyAuth,
): string {
  try {
    new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  const match = /^([a-z][a-z0-9+.-]*:\/\/)(?:[^/?#@]*@)?([^/?#]+)(.*)$/i.exec(
    rawUrl,
  );
  if (!match) return rawUrl;
  const [, scheme, authority, rest] = match;
  if (!scheme || !authority) return rawUrl;
  return `${scheme}${encodeURIComponent(proxyAuth.username)}:${encodeURIComponent(proxyAuth.password)}@${authority}${rest ?? ""}`;
}

function buildShellEnvironment(
  root: string,
  proxyAuth?: SandboxProxyAuth,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MUSE_WORKSPACE_ROOT: root,
  };
  if (!proxyAuth) return env;
  for (const key of PROXY_ENV_KEYS) {
    const current = env[key]?.trim();
    if (!current) continue;
    env[key] = embedProxyCredentials(current, proxyAuth);
  }
  return env;
}

function scrubProxySecret(text: string, proxyAuth?: SandboxProxyAuth): string {
  if (!proxyAuth || text.length === 0) return text;
  const secrets = new Set([
    proxyAuth.password,
    encodeURIComponent(proxyAuth.password),
  ]);
  let result = text;
  for (const secret of secrets) {
    if (secret.length === 0) continue;
    if (result.includes(secret)) {
      result = result.split(secret).join("[redacted]");
    }
  }
  return result;
}

export class SandboxWorkspace {
  private readonly root: string;
  private readonly artifactsRoot: string;
  private readonly browserProfileRoot: string;
  private readonly maxReadBytes: number;
  private readonly maxRawReadBytes: number;
  private readonly maxWriteBytes: number;
  private readonly maxOutputBytes: number;
  private readonly maxArtifactBytes: number;
  private readonly defaultCommandTimeoutMs: number;
  private readonly maxCommandTimeoutMs: number;
  private readonly processGroups = new Set<number>();

  constructor(options: SandboxWorkspaceOptions) {
    this.root = path.resolve(options.root);
    this.artifactsRoot = path.resolve(
      options.artifactsRoot ?? path.join(this.root, "..", "artifacts"),
    );
    this.browserProfileRoot = path.resolve(
      options.browserProfileRoot ?? path.join(this.root, "..", "browser-profile"),
    );
    this.maxReadBytes = Math.max(1, options.maxReadBytes ?? SANDBOX_MAX_READ_BYTES);
    this.maxRawReadBytes = Math.max(
      1,
      options.maxRawReadBytes ?? SANDBOX_MAX_RAW_READ_BYTES,
    );
    this.maxWriteBytes = Math.max(
      1,
      options.maxWriteBytes ?? SANDBOX_MAX_WRITE_BYTES,
    );
    this.maxOutputBytes = Math.max(
      1,
      options.maxOutputBytes ?? SANDBOX_MAX_COMMAND_OUTPUT_BYTES,
    );
    this.maxArtifactBytes = Math.max(
      1,
      options.maxArtifactBytes ?? SANDBOX_MAX_ARTIFACT_BYTES,
    );
    this.defaultCommandTimeoutMs = Math.max(
      1,
      options.defaultCommandTimeoutMs ?? SANDBOX_DEFAULT_COMMAND_TIMEOUT_MS,
    );
    this.maxCommandTimeoutMs = Math.max(
      this.defaultCommandTimeoutMs,
      options.maxCommandTimeoutMs ?? SANDBOX_MAX_COMMAND_TIMEOUT_MS,
    );
  }

  private async ensureRoot(): Promise<string> {
    await mkdir(this.root, { recursive: true });
    return realpath(this.root);
  }

  private normalizeRelative(input: string): string {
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

  private async resolveSafePath(input: string): Promise<{
    absolute: string;
    relative: string;
    realRoot: string;
  }> {
    const raw = this.normalizeRelative(input);
    const realRoot = await this.ensureRoot();
    const absolute = path.resolve(this.root, raw);
    if (
      absolute !== this.root &&
      !absolute.startsWith(`${this.root}${path.sep}`)
    ) {
      throw new SandboxWorkspaceError(
        "PATH_ESCAPE",
        `Path "${input}" escapes the Sandbox workspace root`,
        403,
      );
    }
    if (absolute === this.root) {
      return {
        absolute,
        relative: ".",
        realRoot,
      };
    }

    let probe = absolute;
    while (!(await exists(probe))) {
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

    const relative = path.relative(this.root, absolute).split(path.sep).join("/");
    return { absolute, relative: relative || ".", realRoot };
  }

  async writeFile(
    inputPath: string,
    content: string,
    options: SandboxWriteOptions = {},
  ): Promise<SandboxWriteFileResult> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await this.resolveSafePath(inputPath);
    if (relative === ".") {
      throw new SandboxWorkspaceError(
        "INVALID_PATH",
        "Cannot write directly to the workspace root",
        400,
      );
    }
    const bytes =
      options.encoding === "base64"
        ? Buffer.from(content, "base64")
        : Buffer.from(content, "utf8");
    if (bytes.byteLength > this.maxWriteBytes) {
      throw new SandboxWorkspaceError(
        "FILE_TOO_LARGE",
        `File content exceeds the ${this.maxWriteBytes}-byte write limit`,
        413,
      );
    }
    await mkdir(path.dirname(absolute), { recursive: true });
    try {
      await writeFile(absolute, bytes, { signal: options.signal });
    } catch (error) {
      if (isDirectoryError(error)) {
        throw new SandboxWorkspaceError(
          "IS_DIRECTORY",
          `Cannot write to "${relative}" because it is a directory`,
          400,
        );
      }
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `Parent directory of "${relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    return { path: relative, bytesWritten: bytes.byteLength };
  }

  async readFile(
    inputPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxReadFileResult> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await this.resolveSafePath(inputPath);
    if (relative === ".") {
      throw new SandboxWorkspaceError(
        "IS_DIRECTORY",
        "Cannot read the workspace root as a file",
        400,
      );
    }

    let info;
    try {
      info = await stat(absolute);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `File "${relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (!info.isFile()) {
      throw new SandboxWorkspaceError(
        "NOT_A_FILE",
        `Path "${relative}" is not a regular file`,
        400,
      );
    }

    const length = Math.min(info.size, this.maxReadBytes);
    const handle = await open(absolute, fsConstants.O_RDONLY);
    const buffer = Buffer.alloc(length);
    try {
      let offset = 0;
      while (offset < length) {
        if (options.signal?.aborted) throw createAbortError();
        const { bytesRead } = await handle.read(
          buffer,
          offset,
          length - offset,
          offset,
        );
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
    } finally {
      await handle.close();
    }

    return {
      path: relative,
      content: buffer.toString("utf8"),
      size: info.size,
      truncated: info.size > this.maxReadBytes,
    };
  }

  async readFileRaw(
    inputPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxReadFileRawResult> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await this.resolveSafePath(inputPath);
    if (relative === ".") {
      throw new SandboxWorkspaceError(
        "IS_DIRECTORY",
        "Cannot read the workspace root as a file",
        400,
      );
    }

    let info;
    try {
      info = await stat(absolute);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `File "${relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (!info.isFile()) {
      throw new SandboxWorkspaceError(
        "NOT_A_FILE",
        `Path "${relative}" is not a regular file`,
        400,
      );
    }

    const length = Math.min(info.size, this.maxRawReadBytes);
    const handle = await open(absolute, fsConstants.O_RDONLY);
    const buffer = Buffer.alloc(length);
    try {
      let offset = 0;
      while (offset < length) {
        if (options.signal?.aborted) throw createAbortError();
        const { bytesRead } = await handle.read(
          buffer,
          offset,
          length - offset,
          offset,
        );
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
    } finally {
      await handle.close();
    }

    return {
      path: relative,
      contentBase64: buffer.toString("base64"),
      size: info.size,
      truncated: info.size > this.maxRawReadBytes,
    };
  }

  async deleteFile(
    inputPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxDeleteFileResult> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await this.resolveSafePath(inputPath);
    if (relative === ".") {
      throw new SandboxWorkspaceError(
        "INVALID_PATH",
        "Cannot delete the workspace root",
        400,
      );
    }
    let info;
    try {
      info = await lstat(absolute);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `File "${relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (info.isDirectory()) {
      throw new SandboxWorkspaceError(
        "IS_DIRECTORY",
        `Cannot delete "${relative}" because it is a directory`,
        400,
      );
    }
    try {
      await unlink(absolute);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `File "${relative}" was not found`,
          404,
        );
      }
      if (isDirectoryError(error)) {
        throw new SandboxWorkspaceError(
          "IS_DIRECTORY",
          `Cannot delete "${relative}" because it is a directory`,
          400,
        );
      }
      throw error;
    }
    return { path: relative, deleted: true };
  }

  async moveFile(
    fromPath: string,
    toPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxMoveFileResult> {
    if (options.signal?.aborted) throw createAbortError();
    const source = await this.resolveSafePath(fromPath);
    const destination = await this.resolveSafePath(toPath);
    if (source.relative === "." || destination.relative === ".") {
      throw new SandboxWorkspaceError(
        "INVALID_PATH",
        "Cannot move the workspace root",
        400,
      );
    }
    try {
      const info = await lstat(source.absolute);
      if (info.isDirectory()) {
        throw new SandboxWorkspaceError(
          "IS_DIRECTORY",
          `Cannot move "${source.relative}" because it is a directory`,
          400,
        );
      }
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `File "${source.relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    await mkdir(path.dirname(destination.absolute), { recursive: true });
    await rename(source.absolute, destination.absolute);
    return {
      from: source.relative,
      to: destination.relative,
      moved: true,
    };
  }

  private globToRegExp(pattern: string): RegExp {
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

  async glob(
    pattern: string,
    inputPath = ".",
    options: SandboxOperationOptions = {},
  ): Promise<SandboxGlobResult> {
    if (options.signal?.aborted) throw createAbortError();
    const matcher = this.globToRegExp(pattern);
    const base = await this.resolveSafePath(inputPath);
    let baseInfo;
    try {
      baseInfo = await stat(base.absolute);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `Directory "${base.relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (!baseInfo.isDirectory()) {
      throw new SandboxWorkspaceError(
        "NOT_A_DIRECTORY",
        `Path "${base.relative}" is not a directory`,
        400,
      );
    }
    const matches: string[] = [];
    const maxMatches = 2_000;
    const walk = async (directory: string, prefix: string): Promise<void> => {
      if (matches.length >= maxMatches) return;
      if (options.signal?.aborted) throw createAbortError();
      let dirents;
      try {
        dirents = await readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }
      for (const dirent of dirents) {
        if (matches.length >= maxMatches) return;
        if (dirent.isSymbolicLink()) continue;
        const relative = prefix ? `${prefix}/${dirent.name}` : dirent.name;
        const absolute = path.join(directory, dirent.name);
        if (dirent.isDirectory()) {
          await walk(absolute, relative);
        } else if (dirent.isFile() && matcher.test(relative)) {
          const workspaceRelative =
            base.relative === "."
              ? relative
              : `${base.relative}/${relative}`;
          matches.push(workspaceRelative);
        }
      }
    };
    await walk(base.absolute, "");
    matches.sort();
    return {
      path: base.relative,
      pattern,
      matches,
    };
  }

  async listDirectory(
    inputPath = ".",
    options: SandboxOperationOptions = {},
  ): Promise<SandboxListDirectoryResult> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await this.resolveSafePath(inputPath);

    let info;
    try {
      info = await stat(absolute);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `Directory "${relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (!info.isDirectory()) {
      throw new SandboxWorkspaceError(
        "NOT_A_DIRECTORY",
        `Path "${relative}" is not a directory`,
        400,
      );
    }

    const dirents = await readdir(absolute, { withFileTypes: true });
    const entries: SandboxDirectoryEntry[] = await Promise.all(
      dirents.map(async (dirent) => {
        let kind: SandboxDirectoryEntry["kind"] = "other";
        if (dirent.isFile()) kind = "file";
        else if (dirent.isDirectory()) kind = "directory";
        else if (dirent.isSymbolicLink()) kind = "symlink";
        let size: number | null = null;
        if (kind === "file") {
          try {
            size = (await stat(path.join(absolute, dirent.name))).size;
          } catch {
            size = null;
          }
        }
        return { name: dirent.name, kind, size };
      }),
    );
    entries.sort((a, b) => a.name.localeCompare(b.name));

    return { path: relative, entries };
  }

  private normalizeArtifactId(input: string): string {
    if (typeof input !== "string") {
      throw new SandboxWorkspaceError(
        "INVALID_ARTIFACT_ID",
        "Artifact id must be a string",
        400,
      );
    }
    const trimmed = input.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > 120 ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed)
    ) {
      throw new SandboxWorkspaceError(
        "INVALID_ARTIFACT_ID",
        "Artifact id is invalid",
        400,
      );
    }
    return trimmed;
  }

  private artifactPath(artifactId: string): string {
    const safeId = this.normalizeArtifactId(artifactId);
    const destination = path.resolve(this.artifactsRoot, safeId);
    if (
      destination !== this.artifactsRoot &&
      !destination.startsWith(`${this.artifactsRoot}${path.sep}`)
    ) {
      throw new SandboxWorkspaceError(
        "PATH_ESCAPE",
        "Artifact path escapes the persistent artifacts area",
        403,
      );
    }
    return destination;
  }

  async publishArtifact(
    artifactId: string,
    sourcePath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactPublishResult> {
    if (options.signal?.aborted) throw createAbortError();
    const destination = this.artifactPath(artifactId);
    const { absolute, relative } = await this.resolveSafePath(sourcePath);
    if (relative === ".") {
      throw new SandboxWorkspaceError(
        "INVALID_PATH",
        "Cannot publish the workspace root as an Artifact",
        400,
      );
    }
    let info;
    try {
      info = await stat(absolute);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `File "${relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (!info.isFile()) {
      throw new SandboxWorkspaceError(
        "NOT_A_FILE",
        `Path "${relative}" is not a regular file`,
        400,
      );
    }
    if (info.size > this.maxArtifactBytes) {
      throw new SandboxWorkspaceError(
        "ARTIFACT_TOO_LARGE",
        `Artifact exceeds the ${this.maxArtifactBytes}-byte limit`,
        413,
      );
    }
    await mkdir(this.artifactsRoot, { recursive: true });
    await copyFile(absolute, destination);
    return { artifactId: this.normalizeArtifactId(artifactId), size: info.size };
  }

  async readArtifact(
    artifactId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactReadResult> {
    if (options.signal?.aborted) throw createAbortError();
    const safeId = this.normalizeArtifactId(artifactId);
    const source = this.artifactPath(safeId);
    let info;
    try {
      info = await stat(source);
    } catch (error) {
      if (isNotFound(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `Artifact "${safeId}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (!info.isFile()) {
      throw new SandboxWorkspaceError(
        "NOT_A_FILE",
        `Artifact "${safeId}" is not a regular file`,
        400,
      );
    }
    const bytes = await readFile(source, { signal: options.signal });
    return {
      artifactId: safeId,
      contentBase64: bytes.toString("base64"),
      size: bytes.byteLength,
    };
  }

  async deleteArtifact(
    artifactId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactDeleteResult> {
    if (options.signal?.aborted) throw createAbortError();
    const safeId = this.normalizeArtifactId(artifactId);
    const target = this.artifactPath(safeId);
    let deleted = true;
    try {
      await unlink(target);
    } catch (error) {
      if (isNotFound(error)) {
        deleted = false;
      } else if (isDirectoryError(error)) {
        throw new SandboxWorkspaceError(
          "NOT_A_FILE",
          `Artifact "${safeId}" is not a regular file`,
          400,
        );
      } else {
        throw error;
      }
    }
    return { artifactId: safeId, deleted };
  }

  private killTrackedProcesses(): void {
    for (const groupId of this.processGroups) {
      try {
        if (process.platform !== "win32") {
          process.kill(-groupId, "SIGKILL");
        } else {
          process.kill(groupId, "SIGKILL");
        }
      } catch {
        // Process group already exited.
      }
    }
    this.processGroups.clear();
  }

  private async clearDirectoryContents(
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

  async resetWorkspace(
    options: SandboxResetOptions = {},
  ): Promise<SandboxWorkspaceResetResult> {
    if (options.signal?.aborted) throw createAbortError();
    this.killTrackedProcesses();
    const realRoot = await this.ensureRoot();
    await this.clearDirectoryContents(realRoot, [
      this.artifactsRoot,
      this.browserProfileRoot,
    ]);
    if (options.clearBrowserProfile) {
      if (
        this.browserProfileRoot !== this.root &&
        this.browserProfileRoot !== this.artifactsRoot
      ) {
        await this.clearDirectoryContents(this.browserProfileRoot, [
          this.root,
          this.artifactsRoot,
        ]);
      }
    }
    return {
      cleared: true,
      browserProfileCleared: Boolean(options.clearBrowserProfile),
      artifactsPreserved: true,
    };
  }

  async runShell(
    command: string,
    options: SandboxShellOptions = {},
  ): Promise<SandboxShellExecResult> {
    if (options.signal?.aborted) throw createAbortError();
    const trimmed = command.trim();
    if (trimmed.length === 0) {
      throw new SandboxWorkspaceError(
        "INVALID_COMMAND",
        "Command must not be empty",
        400,
      );
    }
    const realRoot = await this.ensureRoot();
    const requestedTimeout =
      options.timeoutMs ?? this.defaultCommandTimeoutMs;
    const timeoutMs = Math.min(
      this.maxCommandTimeoutMs,
      Math.max(1, Math.floor(requestedTimeout)),
    );

    const startedAt = Date.now();
    const proxyAuth = options.proxyAuth;
    const shellEnvironment = buildShellEnvironment(realRoot, proxyAuth);
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let capturedBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    return await new Promise<SandboxShellExecResult>((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = spawn("/bin/bash", ["-c", trimmed], {
          cwd: realRoot,
          detached: process.platform !== "win32",
          env: shellEnvironment,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        reject(
          new SandboxWorkspaceError(
            "EXEC_FAILED",
            scrubProxySecret(
              error instanceof Error ? error.message : String(error),
              proxyAuth,
            ),
            500,
          ),
        );
        return;
      }

      if (child.pid) {
        this.processGroups.add(child.pid);
      }

      const killTree = () => {
        if (!child.pid) return;
        try {
          if (process.platform !== "win32") {
            process.kill(-child.pid, "SIGKILL");
          } else {
            child.kill("SIGKILL");
          }
        } catch {
          try {
            child.kill("SIGKILL");
          } catch {
            // Process already exited.
          }
        }
      };

      const cleanup = () => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
      };

      const capture = (target: Buffer[], chunk: Buffer) => {
        const remaining = this.maxOutputBytes - capturedBytes;
        if (remaining <= 0) {
          truncated = true;
          return;
        }
        if (chunk.byteLength > remaining) {
          truncated = true;
          target.push(chunk.subarray(0, remaining));
          capturedBytes += remaining;
          return;
        }
        target.push(chunk);
        capturedBytes += chunk.byteLength;
      };

      child.stdout?.on("data", (chunk: Buffer) => capture(stdoutChunks, chunk));
      child.stderr?.on("data", (chunk: Buffer) => capture(stderrChunks, chunk));

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        killTree();
        reject(createAbortError());
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });

      const timer = setTimeout(() => {
        if (settled) return;
        timedOut = true;
        killTree();
      }, timeoutMs);

      child.once("error", (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new SandboxWorkspaceError(
            "EXEC_FAILED",
            `Unable to start command: ${scrubProxySecret(error.message, proxyAuth)}`,
            500,
          ),
        );
      });

      child.once("close", (code, signal) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (child.pid) {
          let groupAlive = false;
          try {
            if (process.platform !== "win32") {
              process.kill(-child.pid, 0);
            } else {
              process.kill(child.pid, 0);
            }
            groupAlive = true;
          } catch {
            groupAlive = false;
          }
          if (!groupAlive) this.processGroups.delete(child.pid);
        }
        resolve({
          command: trimmed,
          exitCode: timedOut ? null : code,
          signal: signal ?? null,
          stdout: scrubProxySecret(
            Buffer.concat(stdoutChunks).toString("utf8"),
            proxyAuth,
          ),
          stderr: scrubProxySecret(
            Buffer.concat(stderrChunks).toString("utf8"),
            proxyAuth,
          ),
          timedOut,
          truncated,
          durationMs: Math.max(0, Date.now() - startedAt),
        });
      });
    });
  }
}
