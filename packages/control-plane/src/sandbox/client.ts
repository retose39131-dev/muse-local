import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import path from "node:path";
import {
  sandboxHealthSchema,
  type SandboxArtifactDeleteResult,
  type SandboxArtifactPublishResult,
  type SandboxArtifactReadResult,
  type SandboxBrowserClearCookiesResult,
  type SandboxBrowserCloseTabResult,
  type SandboxBrowserScreenshotResult,
  type SandboxBrowserSnapshotResult,
  type SandboxBrowserStateResult,
  type SandboxBrowserTakeoverLockResult,
  type SandboxBrowserTabsResult,
  type SandboxBrowserTakeoverReleaseResult,
  type SandboxBrowserThumbnailResult,
  type SandboxDeleteFileResult,
  type SandboxGlobResult,
  type SandboxMoveFileResult,
  type SandboxHealthResponse,
  type SandboxListDirectoryResult,
  type SandboxReadFileRawResult,
  type SandboxReadFileResult,
  type SandboxRpcRequest,
  type SandboxShellExecResult,
  type SandboxShellOptions as SharedSandboxShellOptions,
  type SandboxWorkspaceResetResult,
  type SandboxWriteFileResult,
} from "@muse/shared";

export type SandboxHealthOutcome =
  | { ok: true; health: SandboxHealthResponse; latencyMs: number }
  | { ok: false; detail: string };

export class SandboxRpcError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = "SandboxRpcError";
    this.code = code;
    this.status = status;
  }
}

export interface SandboxOperationOptions {
  signal?: AbortSignal;
}

export interface SandboxWriteOptions extends SandboxOperationOptions {
  encoding?: "utf8" | "base64";
}

export interface SandboxShellOptions
  extends SandboxOperationOptions, SharedSandboxShellOptions {}

export interface SandboxResetClientOptions extends SandboxOperationOptions {
  clearBrowserProfile?: boolean;
}

/**
 * The single Control Plane <-> Sandbox RPC seam. Tests can inject a local
 * implementation backed by a temporary directory without standing up the
 * Sandbox HTTP service.
 */
export interface SandboxClientLike {
  isConfigured(): boolean;
  health(): Promise<SandboxHealthOutcome>;
  readFile(
    filePath: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxReadFileResult>;
  /** Optional byte-accurate read used for binary detection and image previews. */
  readFileRaw?(
    filePath: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxReadFileRawResult>;
  writeFile(
    filePath: string,
    content: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxWriteFileResult>;
  /**
   * Optional binary write capability. Implementations backed by the real
   * Sandbox RPC support base64 transport; lightweight test doubles may omit it
   * when only text attachments are exercised.
   */
  writeFileBytes?(
    filePath: string,
    bytes: Uint8Array,
    options?: SandboxOperationOptions,
  ): Promise<SandboxWriteFileResult>;
  deleteFile?(
    filePath: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxDeleteFileResult>;
  moveFile?(
    fromPath: string,
    toPath: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxMoveFileResult>;
  glob?(
    pattern: string,
    dirPath?: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxGlobResult>;
  listDirectory(
    dirPath?: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxListDirectoryResult>;
  runShell(
    command: string,
    options?: SandboxShellOptions,
  ): Promise<SandboxShellExecResult>;
  /** Browser control RPCs. Optional so lightweight workspace test doubles can omit them. */
  browserNavigate?(
    runId: string,
    url: string,
    options?: {
      waitUntil?: "load" | "domcontentloaded" | "networkidle";
      timeoutMs?: number;
      signal?: AbortSignal;
    },
  ): Promise<SandboxBrowserSnapshotResult>;
  browserRead?(
    runId: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserSnapshotResult>;
  browserSnapshot?(
    runId: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserSnapshotResult>;
  browserClick?(
    runId: string,
    target: string | { selector?: string; ref?: string },
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<SandboxBrowserSnapshotResult>;
  browserFill?(
    runId: string,
    input: {
      selector?: string;
      ref?: string;
      value: string;
      submit?: boolean;
      timeoutMs?: number;
    },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserSnapshotResult>;
  browserScreenshot?(
    runId: string,
    options?: { path?: string; signal?: AbortSignal },
  ): Promise<SandboxBrowserScreenshotResult>;
  browserScroll?(
    runId: string,
    input: {
      deltaX?: number;
      deltaY?: number;
      selector?: string;
      timeoutMs?: number;
    },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserSnapshotResult>;
  browserBack?(
    runId: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<SandboxBrowserSnapshotResult>;
  browserTabs?(
    runId: string,
    input: {
      action: "list" | "switch" | "close";
      targetRunId?: string;
    },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserTabsResult>;
  browserWait?(
    runId: string,
    input: { ms?: number; selector?: string; timeoutMs?: number },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserSnapshotResult>;
  browserKeyboard?(
    runId: string,
    input: {
      key?: string;
      text?: string;
      selector?: string;
      timeoutMs?: number;
    },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserSnapshotResult>;
  browserThumbnail?(
    input?: { runId?: string },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserThumbnailResult>;
  browserClearCookies?(
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserClearCookiesResult>;
  browserState?(options?: SandboxOperationOptions): Promise<SandboxBrowserStateResult>;
  browserCloseTab?(
    runId: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserCloseTabResult>;
  browserTakeoverLock?(
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserTakeoverLockResult>;
  browserTakeoverRelease?(
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserTakeoverReleaseResult>;
  /** Resolves the authenticated noVNC/websockify upstream URL when available. */
  vncUrl?(vncPort?: number): string | null;
  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxArtifactPublishResult>;
  readArtifact(
    artifactId: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxArtifactReadResult>;
  deleteArtifact(
    artifactId: string,
    options?: SandboxOperationOptions,
  ): Promise<SandboxArtifactDeleteResult>;
  resetWorkspace(
    options?: SandboxResetClientOptions,
  ): Promise<SandboxWorkspaceResetResult>;
}

export interface SandboxClientOptions {
  url?: string | null;
  urlFile?: string | null;
  timeoutMs?: number;
  vncPort?: number;
}

type ResolvedTarget =
  | { ok: true; url: string }
  | { ok: false; detail: string };

function normalizeHttpUrl(
  raw: string,
  source: string,
): ResolvedTarget {
  const value = raw.trim().replace(/\/+$/, "");
  if (!value) {
    return { ok: false, detail: `${source} is empty` };
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, detail: `${source} is not a valid URL` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, detail: `${source} must use http or https` };
  }
  return { ok: true, url: value };
}

function describeFailure(error: unknown, timeoutMs: number): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return `Sandbox health check timed out after ${timeoutMs}ms`;
    }
    return error.message || error.name;
  }
  return String(error);
}

function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export class SandboxClient implements SandboxClientLike {
  private readonly staticUrl: string | null;
  private readonly urlFile: string | null;
  private readonly timeoutMs: number;
  private readonly vncPort: number;

  constructor(
    optionsOrUrl?: string | null | SandboxClientOptions,
    timeoutMs = 3_000,
  ) {
    if (
      optionsOrUrl !== null &&
      typeof optionsOrUrl === "object"
    ) {
      const trimmedUrl = optionsOrUrl.url?.trim() ?? "";
      this.staticUrl = trimmedUrl
        ? trimmedUrl.replace(/\/+$/, "")
        : null;
      const trimmedFile = optionsOrUrl.urlFile?.trim() ?? "";
      this.urlFile = trimmedFile ? path.resolve(trimmedFile) : null;
      this.timeoutMs = optionsOrUrl.timeoutMs ?? 3_000;
      this.vncPort = optionsOrUrl.vncPort ?? 6080;
    } else {
      const trimmedUrl = optionsOrUrl?.trim() ?? "";
      this.staticUrl = trimmedUrl
        ? trimmedUrl.replace(/\/+$/, "")
        : null;
      this.urlFile = null;
      this.timeoutMs = timeoutMs;
      this.vncPort = 6080;
    }
  }

  isConfigured(): boolean {
    return this.staticUrl !== null || this.urlFile !== null;
  }

  private resolveBaseUrl(): ResolvedTarget {
    if (this.urlFile) {
      let raw: string;
      try {
        raw = readFileSync(this.urlFile, "utf8");
      } catch (error) {
        const missing =
          error instanceof Error &&
          "code" in error &&
          (error as { code?: unknown }).code === "ENOENT";
        if (!missing) {
          const reason = error instanceof Error ? error.message : String(error);
          return {
            ok: false,
            detail: `Sandbox URL file ${this.urlFile} is not readable (${reason})`,
          };
        }
        if (this.staticUrl) {
          return normalizeHttpUrl(this.staticUrl, "MUSE_SANDBOX_URL");
        }
        return {
          ok: false,
          detail: `Sandbox URL file ${this.urlFile} is not available yet`,
        };
      }

      if (raw.trim().length > 0) {
        return normalizeHttpUrl(raw, `Sandbox URL file ${this.urlFile}`);
      }
      if (this.staticUrl) {
        return normalizeHttpUrl(this.staticUrl, "MUSE_SANDBOX_URL");
      }
      return { ok: false, detail: `Sandbox URL file ${this.urlFile} is empty` };
    }

    if (this.staticUrl) {
      return normalizeHttpUrl(this.staticUrl, "MUSE_SANDBOX_URL");
    }
    return { ok: false, detail: "Sandbox RPC endpoint is not configured" };
  }

  async health(): Promise<SandboxHealthOutcome> {
    const target = this.resolveBaseUrl();
    if (!target.ok) {
      return { ok: false, detail: target.detail };
    }

    const startedAt = performance.now();
    try {
      const response = await fetch(`${target.url}/health`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        return {
          ok: false,
          detail: `Sandbox health check failed with HTTP ${response.status}`,
        };
      }
      const payload: unknown = await response.json();
      const parsed = sandboxHealthSchema.safeParse(payload);
      if (!parsed.success) {
        return {
          ok: false,
          detail: "Sandbox returned an unexpected health response",
        };
      }
      return {
        ok: true,
        health: parsed.data,
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      };
    } catch (error) {
      return { ok: false, detail: describeFailure(error, this.timeoutMs) };
    }
  }

  private async rpc<T>(
    request: SandboxRpcRequest,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<T> {
    if (options.signal?.aborted) throw createAbortError();
    const target = this.resolveBaseUrl();
    if (!target.ok) {
      throw new SandboxRpcError(
        "SANDBOX_NOT_CONFIGURED",
        target.detail,
        503,
      );
    }

    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)];
    if (options.signal) signals.push(options.signal);

    let response: Response;
    try {
      response = await fetch(`${target.url}/rpc`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
        signal: AbortSignal.any(signals),
      });
    } catch (error) {
      if (options.signal?.aborted) throw createAbortError();
      if (
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError")
      ) {
        throw new SandboxRpcError(
          "SANDBOX_TIMEOUT",
          `Sandbox RPC timed out after ${timeoutMs}ms`,
          504,
        );
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new SandboxRpcError(
        "SANDBOX_UNREACHABLE",
        `Sandbox RPC is unreachable: ${reason}`,
        503,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new SandboxRpcError(
        "SANDBOX_INVALID_RESPONSE",
        `Sandbox returned a non-JSON response (HTTP ${response.status})`,
        response.status,
      );
    }

    if (
      payload &&
      typeof payload === "object" &&
      "ok" in payload &&
      (payload as { ok?: unknown }).ok === true &&
      response.ok
    ) {
      if (!("result" in payload)) {
        throw new SandboxRpcError(
          "SANDBOX_INVALID_RESPONSE",
          "Sandbox RPC response is missing a result",
          502,
        );
      }
      return (payload as { result: T }).result;
    }

    const errorObj =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      (payload as { error?: unknown }).error &&
      typeof (payload as { error?: unknown }).error === "object"
        ? (payload as { error: { code?: unknown; message?: unknown } }).error
        : null;
    throw new SandboxRpcError(
      typeof errorObj?.code === "string" ? errorObj.code : "SANDBOX_RPC_ERROR",
      typeof errorObj?.message === "string"
        ? errorObj.message
        : `Sandbox RPC failed with HTTP ${response.status}`,
      response.status,
    );
  }

  readFile(
    filePath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxReadFileResult> {
    return this.rpc<SandboxReadFileResult>(
      { method: "fs.read", path: filePath },
      { signal: options.signal },
    );
  }

  writeFile(
    filePath: string,
    content: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxWriteFileResult> {
    return this.rpc<SandboxWriteFileResult>(
      { method: "fs.write", path: filePath, content },
      { signal: options.signal },
    );
  }

  readFileRaw(
    filePath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxReadFileRawResult> {
    return this.rpc<SandboxReadFileRawResult>(
      { method: "fs.readRaw", path: filePath },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  deleteFile(
    filePath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxDeleteFileResult> {
    return this.rpc<SandboxDeleteFileResult>(
      { method: "fs.delete", path: filePath },
      { signal: options.signal },
    );
  }

  moveFile(
    fromPath: string,
    toPath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxMoveFileResult> {
    return this.rpc<SandboxMoveFileResult>(
      { method: "fs.move", from: fromPath, to: toPath },
      { signal: options.signal },
    );
  }

  glob(
    pattern: string,
    dirPath = ".",
    options: SandboxOperationOptions = {},
  ): Promise<SandboxGlobResult> {
    return this.rpc<SandboxGlobResult>(
      { method: "fs.glob", pattern, path: dirPath },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  writeFileBytes(
    filePath: string,
    bytes: Uint8Array,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxWriteFileResult> {
    return this.rpc<SandboxWriteFileResult>(
      {
        method: "fs.write",
        path: filePath,
        content: Buffer.from(bytes).toString("base64"),
        encoding: "base64",
      },
      { signal: options.signal },
    );
  }

  listDirectory(
    dirPath = ".",
    options: SandboxOperationOptions = {},
  ): Promise<SandboxListDirectoryResult> {
    return this.rpc<SandboxListDirectoryResult>(
      { method: "fs.list", path: dirPath },
      { signal: options.signal },
    );
  }

  runShell(
    command: string,
    options: SandboxShellOptions = {},
  ): Promise<SandboxShellExecResult> {
    const execTimeout = options.timeoutMs ?? 10_000;
    return this.rpc<SandboxShellExecResult>(
      {
        method: "shell.exec",
        command,
        ...(options.timeoutMs !== undefined
          ? { timeoutMs: options.timeoutMs }
          : {}),
        ...(options.proxyAuth ? { proxyAuth: options.proxyAuth } : {}),
      },
      {
        signal: options.signal,
        timeoutMs: Math.max(this.timeoutMs, execTimeout + 5_000),
      },
    );
  }
  browserNavigate(
    runId: string,
    url: string,
    options: {
      waitUntil?: "load" | "domcontentloaded" | "networkidle";
      timeoutMs?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      {
        method: "browser.navigate",
        runId,
        url,
        ...(options.waitUntil !== undefined
          ? { waitUntil: options.waitUntil }
          : {}),
        ...(options.timeoutMs !== undefined
          ? { timeoutMs: options.timeoutMs }
          : {}),
      },
      {
        signal: options.signal,
        timeoutMs: Math.max(this.timeoutMs, 65_000),
      },
    );
  }

  browserRead(
    runId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      { method: "browser.read", runId },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  browserSnapshot(
    runId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      { method: "browser.snapshot", runId },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  browserClick(
    runId: string,
    target: string | { selector?: string; ref?: string },
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    const fields =
      typeof target === "string" ? { selector: target } : target;
    return this.rpc<SandboxBrowserSnapshotResult>(
      {
        method: "browser.click",
        runId,
        ...(fields.selector !== undefined ? { selector: fields.selector } : {}),
        ...(fields.ref !== undefined ? { ref: fields.ref } : {}),
        ...(options.timeoutMs !== undefined
          ? { timeoutMs: options.timeoutMs }
          : {}),
      },
      {
        signal: options.signal,
        timeoutMs: Math.max(this.timeoutMs, 65_000),
      },
    );
  }

  browserFill(
    runId: string,
    input: {
      selector?: string;
      ref?: string;
      value: string;
      submit?: boolean;
      timeoutMs?: number;
    },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      {
        method: "browser.fill",
        runId,
        ...(input.selector !== undefined ? { selector: input.selector } : {}),
        ...(input.ref !== undefined ? { ref: input.ref } : {}),
        value: input.value,
        ...(input.submit !== undefined ? { submit: input.submit } : {}),
        ...(input.timeoutMs !== undefined
          ? { timeoutMs: input.timeoutMs }
          : {}),
      },
      {
        signal: options.signal,
        timeoutMs: Math.max(this.timeoutMs, 65_000),
      },
    );
  }

  browserScreenshot(
    runId: string,
    options: { path?: string; signal?: AbortSignal } = {},
  ): Promise<SandboxBrowserScreenshotResult> {
    return this.rpc<SandboxBrowserScreenshotResult>(
      {
        method: "browser.screenshot",
        runId,
        ...(options.path !== undefined ? { path: options.path } : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  browserScroll(
    runId: string,
    input: {
      deltaX?: number;
      deltaY?: number;
      selector?: string;
      timeoutMs?: number;
    },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      {
        method: "browser.scroll",
        runId,
        ...(input.deltaX !== undefined ? { deltaX: input.deltaX } : {}),
        ...(input.deltaY !== undefined ? { deltaY: input.deltaY } : {}),
        ...(input.selector !== undefined ? { selector: input.selector } : {}),
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 65_000) },
    );
  }

  browserBack(
    runId: string,
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      {
        method: "browser.back",
        runId,
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 65_000) },
    );
  }

  browserTabs(
    runId: string,
    input: { action: "list" | "switch" | "close"; targetRunId?: string },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserTabsResult> {
    return this.rpc<SandboxBrowserTabsResult>(
      {
        method: "browser.tabs",
        runId,
        action: input.action,
        ...(input.targetRunId !== undefined
          ? { targetRunId: input.targetRunId }
          : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 65_000) },
    );
  }

  browserWait(
    runId: string,
    input: { ms?: number; selector?: string; timeoutMs?: number },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      {
        method: "browser.wait",
        runId,
        ...(input.ms !== undefined ? { ms: input.ms } : {}),
        ...(input.selector !== undefined ? { selector: input.selector } : {}),
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 65_000) },
    );
  }

  browserKeyboard(
    runId: string,
    input: {
      key?: string;
      text?: string;
      selector?: string;
      timeoutMs?: number;
    },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpc<SandboxBrowserSnapshotResult>(
      {
        method: "browser.keyboard",
        runId,
        ...(input.key !== undefined ? { key: input.key } : {}),
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.selector !== undefined ? { selector: input.selector } : {}),
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 65_000) },
    );
  }

  browserThumbnail(
    input: { runId?: string } = {},
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserThumbnailResult> {
    return this.rpc<SandboxBrowserThumbnailResult>(
      {
        method: "browser.thumbnail",
        ...(input.runId !== undefined ? { runId: input.runId } : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  browserClearCookies(
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserClearCookiesResult> {
    return this.rpc<SandboxBrowserClearCookiesResult>(
      { method: "browser.clearCookies" },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactPublishResult> {
    return this.rpc<SandboxArtifactPublishResult>(
      {
        method: "artifact.publish",
        artifactId,
        path: sourcePath,
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  browserState(
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserStateResult> {
    return this.rpc<SandboxBrowserStateResult>(
      { method: "browser.state" },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 10_000) },
    );
  }

  browserCloseTab(
    runId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserCloseTabResult> {
    return this.rpc<SandboxBrowserCloseTabResult>(
      { method: "browser.closeTab", runId },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 10_000) },
    );
  }

  browserTakeoverLock(
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserTakeoverLockResult> {
    return this.rpc<SandboxBrowserTakeoverLockResult>(
      { method: "browser.takeover.lock" },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 10_000) },
    );
  }

  browserTakeoverRelease(
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserTakeoverReleaseResult> {
    return this.rpc<SandboxBrowserTakeoverReleaseResult>(
      { method: "browser.takeover.release" },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 10_000) },
    );
  }

  vncUrl(vncPort = this.vncPort): string | null {
    const target = this.resolveBaseUrl();
    if (!target.ok) return null;
    try {
      const parsed = new URL(target.url);
      parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
      parsed.port = String(vncPort);
      parsed.pathname = "/websockify";
      parsed.search = "";
      parsed.hash = "";
      return parsed.toString();
    } catch {
      return null;
    }
  }

  readArtifact(
    artifactId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactReadResult> {
    return this.rpc<SandboxArtifactReadResult>(
      { method: "artifact.read", artifactId },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }

  deleteArtifact(
    artifactId: string,
    options: SandboxOperationOptions = {},
  ): Promise<SandboxArtifactDeleteResult> {
    return this.rpc<SandboxArtifactDeleteResult>(
      { method: "artifact.delete", artifactId },
      { signal: options.signal },
    );
  }

  resetWorkspace(
    options: SandboxResetClientOptions = {},
  ): Promise<SandboxWorkspaceResetResult> {
    return this.rpc<SandboxWorkspaceResetResult>(
      {
        method: "workspace.reset",
        ...(options.clearBrowserProfile !== undefined
          ? { clearBrowserProfile: options.clearBrowserProfile }
          : {}),
      },
      { signal: options.signal, timeoutMs: Math.max(this.timeoutMs, 20_000) },
    );
  }
}
