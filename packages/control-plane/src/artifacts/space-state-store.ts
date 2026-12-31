import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  MAX_SPACE_STATE_BYTES,
  type SpaceStateResponse,
} from "@muse/shared";
import { AppError } from "../errors.js";

const SAFE_ARTIFACT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * File-backed persistent JSON state store for interactive Spaces (HTML
 * Artifacts). Uses per-artifact serialized atomic write-then-rename inside
 * `<dataDir>/space-states/` with strict ID validation and size bounds.
 */
export class SpaceStateStore {
  private readonly dir: string;
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, "space-states");
  }

  private resolvePath(artifactId: string): string {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) {
      throw new AppError(
        400,
        "INVALID_ARTIFACT_ID",
        "Invalid Artifact identifier",
      );
    }
    const target = path.resolve(this.dir, `${artifactId}.json`);
    const root = path.resolve(this.dir);
    if (!target.startsWith(`${root}${path.sep}`)) {
      throw new AppError(
        400,
        "INVALID_ARTIFACT_ID",
        "Invalid Artifact identifier",
      );
    }
    return target;
  }

  private enqueue<T>(artifactId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(artifactId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    this.queues.set(artifactId, next);
    void next.finally(() => {
      if (this.queues.get(artifactId) === next) {
        this.queues.delete(artifactId);
      }
    });
    return next;
  }

  private async readFromDisk(
    artifactId: string,
    filePath: string,
  ): Promise<SpaceStateResponse> {
    try {
      const [raw, stat] = await Promise.all([
        fs.readFile(filePath, "utf8"),
        fs.stat(filePath),
      ]);
      const parsed: unknown = JSON.parse(raw);
      return {
        artifactId,
        state: isRecord(parsed) ? parsed : {},
        updatedAt: stat.mtime.toISOString(),
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        return { artifactId, state: {}, updatedAt: null };
      }
      if (error instanceof SyntaxError) {
        return { artifactId, state: {}, updatedAt: null };
      }
      throw new AppError(
        500,
        "SPACE_STATE_READ_FAILED",
        "Unable to read Space state",
      );
    }
  }

  private async persistSerialized(
    artifactId: string,
    filePath: string,
    state: Record<string, unknown>,
    serialized: string,
  ): Promise<SpaceStateResponse> {
    await fs.mkdir(this.dir, { recursive: true });
    const tempPath = `${filePath}.${randomUUID()}.tmp`;
    const updatedAt = new Date().toISOString();
    try {
      await fs.writeFile(tempPath, serialized, "utf8");
      await fs.rename(tempPath, filePath);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
    return { artifactId, state, updatedAt };
  }

  async read(artifactId: string): Promise<SpaceStateResponse> {
    const filePath = this.resolvePath(artifactId);
    return await this.readFromDisk(artifactId, filePath);
  }

  write(
    artifactId: string,
    state: Record<string, unknown>,
  ): Promise<SpaceStateResponse> {
    const filePath = this.resolvePath(artifactId);
    const serialized = JSON.stringify(state);
    if (Buffer.byteLength(serialized, "utf8") > MAX_SPACE_STATE_BYTES) {
      return Promise.reject(
        new AppError(
          413,
          "SPACE_STATE_TOO_LARGE",
          `Space state exceeds maximum size of ${MAX_SPACE_STATE_BYTES} bytes`,
        ),
      );
    }
    return this.enqueue(artifactId, () =>
      this.persistSerialized(artifactId, filePath, state, serialized),
    );
  }

  patch(
    artifactId: string,
    partial: Record<string, unknown>,
  ): Promise<SpaceStateResponse> {
    const filePath = this.resolvePath(artifactId);
    return this.enqueue(artifactId, async () => {
      const current = await this.readFromDisk(artifactId, filePath);
      const merged = { ...current.state, ...partial };
      const serialized = JSON.stringify(merged);
      if (Buffer.byteLength(serialized, "utf8") > MAX_SPACE_STATE_BYTES) {
        throw new AppError(
          413,
          "SPACE_STATE_TOO_LARGE",
          `Space state exceeds maximum size of ${MAX_SPACE_STATE_BYTES} bytes`,
        );
      }
      return await this.persistSerialized(
        artifactId,
        filePath,
        merged,
        serialized,
      );
    });
  }

  remove(artifactId: string): Promise<void> {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return Promise.resolve();
    const filePath = this.resolvePath(artifactId);
    return this.enqueue(artifactId, async () => {
      await fs.rm(filePath, { force: true }).catch(() => undefined);
    });
  }

  async clearAll(): Promise<void> {
    const inflight = [...this.queues.values()];
    if (inflight.length > 0) {
      await Promise.allSettled(inflight);
    }
    await fs.rm(this.dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
