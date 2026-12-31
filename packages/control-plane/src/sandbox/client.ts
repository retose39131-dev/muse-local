import type {
  SandboxArtifactDeleteResult, SandboxArtifactPublishResult, SandboxArtifactReadResult,
  SandboxBrowserClearCookiesResult, SandboxBrowserCloseTabResult, SandboxBrowserDownloadResult,
  SandboxBrowserScreenshotResult, SandboxBrowserSnapshotResult, SandboxBrowserStateResult,
  SandboxBrowserTabsResult, SandboxBrowserTakeoverLockResult, SandboxBrowserTakeoverReleaseResult,
  SandboxBrowserThumbnailResult, SandboxBrowserUploadResult, SandboxDeleteFileResult,
  SandboxEditFileResult, SandboxGlobResult, SandboxListDirectoryResult, SandboxMoveFileResult,
  SandboxReadFileRawResult, SandboxReadFileResult, SandboxRpcRequest,
  SandboxShellExecResult, SandboxWorkspaceResetResult, SandboxWriteFileResult,
} from "@muse/shared";
import {
  type SandboxClientLike, type SandboxClientOptions, type SandboxEditFileOptions,
  type SandboxHealthOutcome, type SandboxOperationOptions, type SandboxResetClientOptions,
  type SandboxShellOptions,
} from "./sandbox-client-types.js";
import {
  callSandboxRpc, checkSandboxHealth, createSandboxTransportConfig,
  resolveSandboxVncUrl, type SandboxTransportConfig,
} from "./sandbox-rpc-transport.js";

export { SandboxRpcError } from "./sandbox-client-types.js";
export type {
  SandboxClientLike, SandboxClientOptions, SandboxEditFileOptions, SandboxHealthOutcome,
  SandboxOperationOptions, SandboxResetClientOptions, SandboxShellOptions, SandboxWriteOptions,
} from "./sandbox-client-types.js";

export class SandboxClient implements SandboxClientLike {
  private readonly transport: SandboxTransportConfig;
  private readonly vncPort: number;

  constructor(
    optionsOrUrl?: string | null | SandboxClientOptions,
    timeoutMs = 3_000,
  ) {
    const setup = createSandboxTransportConfig(optionsOrUrl, timeoutMs);
    this.transport = setup.config;
    this.vncPort = setup.vncPort;
  }

  isConfigured(): boolean {
    return this.transport.staticUrl !== null || this.transport.urlFile !== null;
  }

  health(): Promise<SandboxHealthOutcome> {
    return checkSandboxHealth(this.transport);
  }

  private rpc<T>(
    request: SandboxRpcRequest,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<T> {
    return callSandboxRpc<T>(this.transport, request, options);
  }

  private rpcWithTimeout<T>(request: SandboxRpcRequest, signal: AbortSignal | undefined, timeoutFloor: number): Promise<T> {
    return this.rpc<T>(request, { signal, timeoutMs: Math.max(this.transport.timeoutMs, timeoutFloor) });
  }

  readFile(filePath: string, options: SandboxOperationOptions = {}): Promise<SandboxReadFileResult> {
    return this.rpc<SandboxReadFileResult>({ method: "fs.read", path: filePath }, { signal: options.signal });
  }

  writeFile(filePath: string, content: string, options: SandboxOperationOptions = {}): Promise<SandboxWriteFileResult> {
    return this.rpc<SandboxWriteFileResult>({ method: "fs.write", path: filePath, content }, { signal: options.signal });
  }

  editFile(filePath: string, input: SandboxEditFileOptions, options: SandboxOperationOptions = {}): Promise<SandboxEditFileResult> {
    return this.rpc<SandboxEditFileResult>(
      { method: "fs.edit", path: filePath, target: input.target, replacement: input.replacement, ...(input.replaceAll !== undefined ? { replaceAll: input.replaceAll } : {}) },
      { signal: options.signal },
    );
  }

  readFileRaw(filePath: string, options: SandboxOperationOptions = {}): Promise<SandboxReadFileRawResult> {
    return this.rpcWithTimeout<SandboxReadFileRawResult>({ method: "fs.readRaw", path: filePath }, options.signal, 20_000);
  }

  deleteFile(filePath: string, options: SandboxOperationOptions = {}): Promise<SandboxDeleteFileResult> {
    return this.rpc<SandboxDeleteFileResult>({ method: "fs.delete", path: filePath }, { signal: options.signal });
  }

  moveFile(fromPath: string, toPath: string, options: SandboxOperationOptions = {}): Promise<SandboxMoveFileResult> {
    return this.rpc<SandboxMoveFileResult>({ method: "fs.move", from: fromPath, to: toPath }, { signal: options.signal });
  }

  glob(pattern: string, dirPath = ".", options: SandboxOperationOptions = {}): Promise<SandboxGlobResult> {
    return this.rpcWithTimeout<SandboxGlobResult>({ method: "fs.glob", pattern, path: dirPath }, options.signal, 20_000);
  }

  writeFileBytes(filePath: string, bytes: Uint8Array, options: SandboxOperationOptions = {}): Promise<SandboxWriteFileResult> {
    return this.rpc<SandboxWriteFileResult>(
      { method: "fs.write", path: filePath, content: Buffer.from(bytes).toString("base64"), encoding: "base64" },
      { signal: options.signal },
    );
  }

  listDirectory(dirPath = ".", options: SandboxOperationOptions = {}): Promise<SandboxListDirectoryResult> {
    return this.rpc<SandboxListDirectoryResult>({ method: "fs.list", path: dirPath }, { signal: options.signal });
  }

  runShell(command: string, options: SandboxShellOptions = {}): Promise<SandboxShellExecResult> {
    const execTimeout = options.timeoutMs ?? 10_000;
    return this.rpcWithTimeout<SandboxShellExecResult>(
      {
        method: "shell.exec",
        command,
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
        ...(options.proxyAuth ? { proxyAuth: options.proxyAuth } : {}),
      },
      options.signal,
      execTimeout + 5_000,
    );
  }

  browserNavigate(
    runId: string,
    url: string,
    options: { waitUntil?: "load" | "domcontentloaded" | "networkidle"; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>(
      {
        method: "browser.navigate",
        runId,
        url,
        ...(options.waitUntil !== undefined ? { waitUntil: options.waitUntil } : {}),
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      },
      options.signal,
      65_000,
    );
  }

  browserRead(runId: string, options: SandboxOperationOptions = {}): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>({ method: "browser.read", runId }, options.signal, 20_000);
  }

  browserSnapshot(runId: string, options: SandboxOperationOptions = {}): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>({ method: "browser.snapshot", runId }, options.signal, 20_000);
  }

  browserClick(
    runId: string,
    target: string | { selector?: string; ref?: string },
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    const fields = typeof target === "string" ? { selector: target } : target;
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>(
      {
        method: "browser.click",
        runId,
        ...(fields.selector !== undefined ? { selector: fields.selector } : {}),
        ...(fields.ref !== undefined ? { ref: fields.ref } : {}),
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      },
      options.signal,
      65_000,
    );
  }

  browserFill(
    runId: string,
    input: { selector?: string; ref?: string; value: string; submit?: boolean; timeoutMs?: number },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>(
      {
        method: "browser.fill",
        runId,
        ...(input.selector !== undefined ? { selector: input.selector } : {}),
        ...(input.ref !== undefined ? { ref: input.ref } : {}),
        value: input.value,
        ...(input.submit !== undefined ? { submit: input.submit } : {}),
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      },
      options.signal,
      65_000,
    );
  }

  browserScreenshot(runId: string, options: { path?: string; signal?: AbortSignal } = {}): Promise<SandboxBrowserScreenshotResult> {
    return this.rpcWithTimeout<SandboxBrowserScreenshotResult>(
      { method: "browser.screenshot", runId, ...(options.path !== undefined ? { path: options.path } : {}) },
      options.signal,
      20_000,
    );
  }

  browserScroll(
    runId: string,
    input: { deltaX?: number; deltaY?: number; selector?: string; timeoutMs?: number },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>(
      { method: "browser.scroll", runId, ...input },
      options.signal,
      65_000,
    );
  }

  browserBack(runId: string, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>(
      { method: "browser.back", runId, ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}) },
      options.signal,
      65_000,
    );
  }

  browserTabs(
    runId: string,
    input: { action: "list" | "switch" | "close"; targetRunId?: string },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserTabsResult> {
    return this.rpcWithTimeout<SandboxBrowserTabsResult>(
      { method: "browser.tabs", runId, ...input },
      options.signal,
      65_000,
    );
  }

  browserWait(
    runId: string,
    input: { ms?: number; selector?: string; timeoutMs?: number },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>(
      { method: "browser.wait", runId, ...input },
      options.signal,
      65_000,
    );
  }

  browserKeyboard(
    runId: string,
    input: { key?: string; text?: string; selector?: string; timeoutMs?: number },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserSnapshotResult> {
    return this.rpcWithTimeout<SandboxBrowserSnapshotResult>(
      { method: "browser.keyboard", runId, ...input },
      options.signal,
      65_000,
    );
  }

  browserThumbnail(input: { runId?: string } = {}, options: SandboxOperationOptions = {}): Promise<SandboxBrowserThumbnailResult> {
    return this.rpcWithTimeout<SandboxBrowserThumbnailResult>({ method: "browser.thumbnail", ...(input.runId !== undefined ? { runId: input.runId } : {}) }, options.signal, 20_000);
  }

  browserClearCookies(options: SandboxOperationOptions = {}): Promise<SandboxBrowserClearCookiesResult> {
    return this.rpcWithTimeout<SandboxBrowserClearCookiesResult>({ method: "browser.clearCookies" }, options.signal, 20_000);
  }

  publishArtifact(artifactId: string, sourcePath: string, options: SandboxOperationOptions = {}): Promise<SandboxArtifactPublishResult> {
    return this.rpcWithTimeout<SandboxArtifactPublishResult>({ method: "artifact.publish", artifactId, path: sourcePath }, options.signal, 20_000);
  }

  browserState(options: SandboxOperationOptions = {}): Promise<SandboxBrowserStateResult> {
    return this.rpcWithTimeout<SandboxBrowserStateResult>({ method: "browser.state" }, options.signal, 10_000);
  }

  browserCloseTab(runId: string, options: SandboxOperationOptions = {}): Promise<SandboxBrowserCloseTabResult> {
    return this.rpcWithTimeout<SandboxBrowserCloseTabResult>({ method: "browser.closeTab", runId }, options.signal, 10_000);
  }

  browserTakeoverLock(options: SandboxOperationOptions = {}): Promise<SandboxBrowserTakeoverLockResult> {
    return this.rpcWithTimeout<SandboxBrowserTakeoverLockResult>({ method: "browser.takeover.lock" }, options.signal, 10_000);
  }

  browserTakeoverRelease(options: SandboxOperationOptions = {}): Promise<SandboxBrowserTakeoverReleaseResult> {
    return this.rpcWithTimeout<SandboxBrowserTakeoverReleaseResult>({ method: "browser.takeover.release" }, options.signal, 10_000);
  }

  browserDownload(
    runId: string,
    input: { ref?: string; selector?: string; url?: string; savePath?: string; timeoutMs?: number },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserDownloadResult> {
    return this.rpcWithTimeout<SandboxBrowserDownloadResult>(
      {
        method: "browser.download",
        runId,
        ...(input.ref !== undefined ? { ref: input.ref } : {}),
        ...(input.selector !== undefined ? { selector: input.selector } : {}),
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.savePath !== undefined ? { savePath: input.savePath } : {}),
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      },
      options.signal,
      65_000,
    );
  }

  browserUpload(
    runId: string,
    input: { ref?: string; selector?: string; paths: string[]; timeoutMs?: number },
    options: SandboxOperationOptions = {},
  ): Promise<SandboxBrowserUploadResult> {
    return this.rpcWithTimeout<SandboxBrowserUploadResult>(
      {
        method: "browser.upload",
        runId,
        ...(input.ref !== undefined ? { ref: input.ref } : {}),
        ...(input.selector !== undefined ? { selector: input.selector } : {}),
        paths: input.paths,
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
      },
      options.signal,
      65_000,
    );
  }

  vncUrl(vncPort = this.vncPort): string | null {
    return resolveSandboxVncUrl(this.transport, vncPort);
  }

  readArtifact(artifactId: string, options: SandboxOperationOptions = {}): Promise<SandboxArtifactReadResult> {
    return this.rpcWithTimeout<SandboxArtifactReadResult>({ method: "artifact.read", artifactId }, options.signal, 20_000);
  }

  deleteArtifact(artifactId: string, options: SandboxOperationOptions = {}): Promise<SandboxArtifactDeleteResult> {
    return this.rpc<SandboxArtifactDeleteResult>({ method: "artifact.delete", artifactId }, { signal: options.signal });
  }

  resetWorkspace(options: SandboxResetClientOptions = {}): Promise<SandboxWorkspaceResetResult> {
    return this.rpcWithTimeout<SandboxWorkspaceResetResult>(
      { method: "workspace.reset", ...(options.clearBrowserProfile !== undefined ? { clearBrowserProfile: options.clearBrowserProfile } : {}) },
      options.signal,
      20_000,
    );
  }
}
