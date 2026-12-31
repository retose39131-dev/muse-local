import { constants as fsConstants } from "node:fs";
import { mkdir, open, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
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
  type SandboxEditFileResult,
  type SandboxGlobResult,
  type SandboxListDirectoryResult,
  type SandboxMoveFileResult,
  type SandboxReadFileRawResult,
  type SandboxReadFileResult,
  type SandboxShellExecResult,
  type SandboxShellOptions as SharedSandboxShellOptions,
  type SandboxWorkspaceResetResult,
  type SandboxWriteFileResult,
} from "@muse/shared";
import {
  normalizeArtifactId,
  WorkspaceArtifactStore,
} from "./workspace-artifacts.js";
import {
  clearDirectoryContents,
  createAbortError,
  ensureWorkspaceRoot,
  globToRegExp,
  isDirectoryError,
  isNotFoundError,
  lstatExisting,
  requireDirectory,
  requireRegularFile,
  resolveSafeWorkspacePath,
  SandboxWorkspaceError,
  statExisting,
} from "./workspace-paths.js";
import {
  editWorkspaceFile,
  type SandboxEditOptions,
} from "./workspace-edit.js";
import {
  executeWorkspaceShell,
  killTrackedProcessGroups,
} from "./workspace-shell.js";

export { SandboxWorkspaceError, type SandboxEditOptions };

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

export class SandboxWorkspace {
  private readonly root: string;
  private readonly artifactsRoot: string;
  private readonly browserProfileRoot: string;
  private readonly maxReadBytes: number;
  private readonly maxRawReadBytes: number;
  private readonly maxWriteBytes: number;
  private readonly maxOutputBytes: number;
  private readonly defaultCommandTimeoutMs: number;
  private readonly maxCommandTimeoutMs: number;
  private readonly processGroups = new Set<number>();
  private readonly artifacts: WorkspaceArtifactStore;

  constructor(options: SandboxWorkspaceOptions) {
    this.root = path.resolve(options.root);
    this.artifactsRoot = path.resolve(
      options.artifactsRoot ?? path.join(this.root, "..", "artifacts"),
    );
    this.browserProfileRoot = path.resolve(
      options.browserProfileRoot ?? path.join(this.root, "..", "browser-profile"),
    );
    this.maxReadBytes = Math.max(1, options.maxReadBytes ?? SANDBOX_MAX_READ_BYTES);
    this.maxRawReadBytes = Math.max(1, options.maxRawReadBytes ?? SANDBOX_MAX_RAW_READ_BYTES);
    this.maxWriteBytes = Math.max(1, options.maxWriteBytes ?? SANDBOX_MAX_WRITE_BYTES);
    this.maxOutputBytes = Math.max(1, options.maxOutputBytes ?? SANDBOX_MAX_COMMAND_OUTPUT_BYTES);
    const maxArtifactBytes = Math.max(1, options.maxArtifactBytes ?? SANDBOX_MAX_ARTIFACT_BYTES);
    this.artifacts = new WorkspaceArtifactStore({
      artifactsRoot: this.artifactsRoot,
      maxArtifactBytes,
    });
    this.defaultCommandTimeoutMs = Math.max(1, options.defaultCommandTimeoutMs ?? SANDBOX_DEFAULT_COMMAND_TIMEOUT_MS);
    this.maxCommandTimeoutMs = Math.max(this.defaultCommandTimeoutMs, options.maxCommandTimeoutMs ?? SANDBOX_MAX_COMMAND_TIMEOUT_MS);
  }

  private async readRegularFile(
    inputPath: string,
    limit: number,
    options: SandboxOperationOptions,
  ): Promise<{ relative: string; buffer: Buffer; size: number }> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await resolveSafeWorkspacePath(
      this.root,
      inputPath,
    );
    if (relative === ".") {
      throw new SandboxWorkspaceError("IS_DIRECTORY", "Cannot read the workspace root as a file", 400);
    }

    const info = await statExisting(absolute, `File "${relative}" was not found`);
    requireRegularFile(info, relative);

    const length = Math.min(info.size, limit);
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
    return { relative, buffer, size: info.size };
  }

  async writeFile(
    inputPath: string,
    content: string,
    options: SandboxWriteOptions = {},
  ): Promise<SandboxWriteFileResult> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await resolveSafeWorkspacePath(
      this.root,
      inputPath,
    );
    if (relative === ".") {
      throw new SandboxWorkspaceError("INVALID_PATH", "Cannot write directly to the workspace root", 400);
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
      if (isNotFoundError(error)) {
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

  editFile(inputPath: string, options: SandboxEditOptions): Promise<SandboxEditFileResult> {
    return editWorkspaceFile({ root: this.root, inputPath, maxWriteBytes: this.maxWriteBytes, ...options });
  }

  async readFile(
    inputPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxReadFileResult> {
    const { relative, buffer, size } = await this.readRegularFile(
      inputPath,
      this.maxReadBytes,
      options,
    );
    return {
      path: relative,
      content: buffer.toString("utf8"),
      size,
      truncated: size > this.maxReadBytes,
    };
  }

  async readFileRaw(
    inputPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxReadFileRawResult> {
    const { relative, buffer, size } = await this.readRegularFile(
      inputPath,
      this.maxRawReadBytes,
      options,
    );
    return {
      path: relative,
      contentBase64: buffer.toString("base64"),
      size,
      truncated: size > this.maxRawReadBytes,
    };
  }

  async deleteFile(
    inputPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxDeleteFileResult> {
    if (options.signal?.aborted) throw createAbortError();
    const { absolute, relative } = await resolveSafeWorkspacePath(
      this.root,
      inputPath,
    );
    if (relative === ".") {
      throw new SandboxWorkspaceError("INVALID_PATH", "Cannot delete the workspace root", 400);
    }
    const info = await lstatExisting(absolute, `File "${relative}" was not found`);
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
      if (isNotFoundError(error)) {
        throw new SandboxWorkspaceError("NOT_FOUND", `File "${relative}" was not found`, 404);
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
    const source = await resolveSafeWorkspacePath(this.root, fromPath);
    const destination = await resolveSafeWorkspacePath(this.root, toPath);
    if (source.relative === "." || destination.relative === ".") {
      throw new SandboxWorkspaceError("INVALID_PATH", "Cannot move the workspace root", 400);
    }
    const info = await lstatExisting(
      source.absolute,
      `File "${source.relative}" was not found`,
    );
    if (info.isDirectory()) {
      throw new SandboxWorkspaceError(
        "IS_DIRECTORY",
        `Cannot move "${source.relative}" because it is a directory`,
        400,
      );
    }
    await mkdir(path.dirname(destination.absolute), { recursive: true });
    await rename(source.absolute, destination.absolute);
    return {
      from: source.relative,
      to: destination.relative,
      moved: true,
    };
  }

  async glob(
    pattern: string,
    inputPath = ".",
    options: SandboxOperationOptions = {},
  ): Promise<SandboxGlobResult> {
    if (options.signal?.aborted) throw createAbortError();
    const matcher = globToRegExp(pattern);
    const base = await resolveSafeWorkspacePath(this.root, inputPath);
    const baseInfo = await statExisting(
      base.absolute,
      `Directory "${base.relative}" was not found`,
    );
    requireDirectory(baseInfo, base.relative);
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
    const { absolute, relative } = await resolveSafeWorkspacePath(
      this.root,
      inputPath,
    );

    const info = await statExisting(
      absolute,
      `Directory "${relative}" was not found`,
    );
    requireDirectory(info, relative);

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

  async publishArtifact(
    artifactId: string,
    sourcePath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactPublishResult> {
    if (options.signal?.aborted) throw createAbortError();
    normalizeArtifactId(artifactId);
    const { absolute, relative } = await resolveSafeWorkspacePath(
      this.root,
      sourcePath,
    );
    if (relative === ".") {
      throw new SandboxWorkspaceError(
        "INVALID_PATH",
        "Cannot publish the workspace root as an Artifact",
        400,
      );
    }
    return this.artifacts.publish(
      artifactId,
      { absolute, relative },
      options,
    );
  }

  readArtifact(
    artifactId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactReadResult> {
    return this.artifacts.read(artifactId, options);
  }

  deleteArtifact(
    artifactId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactDeleteResult> {
    return this.artifacts.delete(artifactId, options);
  }

  async resetWorkspace(
    options: SandboxResetOptions = {},
  ): Promise<SandboxWorkspaceResetResult> {
    if (options.signal?.aborted) throw createAbortError();
    killTrackedProcessGroups(this.processGroups);
    const realRoot = await ensureWorkspaceRoot(this.root);
    await clearDirectoryContents(realRoot, [
      this.artifactsRoot,
      this.browserProfileRoot,
    ]);
    if (options.clearBrowserProfile) {
      if (
        this.browserProfileRoot !== this.root &&
        this.browserProfileRoot !== this.artifactsRoot
      ) {
        await clearDirectoryContents(this.browserProfileRoot, [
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

  runShell(
    command: string,
    options: SandboxShellOptions = {},
  ): Promise<SandboxShellExecResult> {
    const requestedTimeout = options.timeoutMs ?? this.defaultCommandTimeoutMs;
    const timeoutMs = Math.min(this.maxCommandTimeoutMs, Math.max(1, Math.floor(requestedTimeout)));
    return executeWorkspaceShell({
      root: this.root,
      command,
      timeoutMs,
      maxOutputBytes: this.maxOutputBytes,
      proxyAuth: options.proxyAuth,
      signal: options.signal,
      processGroups: this.processGroups,
    });
  }
}
