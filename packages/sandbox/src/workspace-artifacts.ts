import { copyFile, mkdir, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import type {
  SandboxArtifactDeleteResult,
  SandboxArtifactPublishResult,
  SandboxArtifactReadResult,
} from "@muse/shared";
import {
  createAbortError,
  isDirectoryError,
  isNotFoundError,
  SandboxWorkspaceError,
} from "./workspace-paths.js";

export function normalizeArtifactId(input: string): string {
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

export function resolveArtifactPath(
  artifactsRoot: string,
  artifactId: string,
): string {
  const safeId = normalizeArtifactId(artifactId);
  const root = path.resolve(artifactsRoot);
  const destination = path.resolve(root, safeId);
  if (
    destination !== root &&
    !destination.startsWith(`${root}${path.sep}`)
  ) {
    throw new SandboxWorkspaceError(
      "PATH_ESCAPE",
      "Artifact path escapes the persistent artifacts area",
      403,
    );
  }
  return destination;
}

export interface WorkspaceArtifactSource {
  absolute: string;
  relative: string;
}

export interface WorkspaceArtifactStoreOptions {
  artifactsRoot: string;
  maxArtifactBytes: number;
}

export class WorkspaceArtifactStore {
  private readonly artifactsRoot: string;
  private readonly maxArtifactBytes: number;

  constructor(options: WorkspaceArtifactStoreOptions) {
    this.artifactsRoot = path.resolve(options.artifactsRoot);
    this.maxArtifactBytes = Math.max(1, options.maxArtifactBytes);
  }

  async publish(
    artifactId: string,
    source: WorkspaceArtifactSource,
    options: { signal?: AbortSignal } = {},
  ): Promise<SandboxArtifactPublishResult> {
    if (options.signal?.aborted) throw createAbortError();
    const safeId = normalizeArtifactId(artifactId);
    const destination = resolveArtifactPath(this.artifactsRoot, safeId);
    let info;
    try {
      info = await stat(source.absolute);
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new SandboxWorkspaceError(
          "NOT_FOUND",
          `File "${source.relative}" was not found`,
          404,
        );
      }
      throw error;
    }
    if (!info.isFile()) {
      throw new SandboxWorkspaceError(
        "NOT_A_FILE",
        `Path "${source.relative}" is not a regular file`,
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
    await copyFile(source.absolute, destination);
    return { artifactId: safeId, size: info.size };
  }

  async read(
    artifactId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<SandboxArtifactReadResult> {
    if (options.signal?.aborted) throw createAbortError();
    const safeId = normalizeArtifactId(artifactId);
    const source = resolveArtifactPath(this.artifactsRoot, safeId);
    let info;
    try {
      info = await stat(source);
    } catch (error) {
      if (isNotFoundError(error)) {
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

  async delete(
    artifactId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<SandboxArtifactDeleteResult> {
    if (options.signal?.aborted) throw createAbortError();
    const safeId = normalizeArtifactId(artifactId);
    const target = resolveArtifactPath(this.artifactsRoot, safeId);
    let deleted = true;
    try {
      await unlink(target);
    } catch (error) {
      if (isNotFoundError(error)) {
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
}
