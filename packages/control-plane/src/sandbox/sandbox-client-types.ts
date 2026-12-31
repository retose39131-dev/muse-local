import type {
  SandboxArtifactDeleteResult,
  SandboxArtifactPublishResult,
  SandboxArtifactReadResult,
  SandboxBrowserClearCookiesResult,
  SandboxBrowserCloseTabResult,
  SandboxBrowserDownloadResult,
  SandboxBrowserScreenshotResult,
  SandboxBrowserSnapshotResult,
  SandboxBrowserStateResult,
  SandboxBrowserTabsResult,
  SandboxBrowserTakeoverLockResult,
  SandboxBrowserTakeoverReleaseResult,
  SandboxBrowserThumbnailResult,
  SandboxBrowserUploadResult,
  SandboxDeleteFileResult,
  SandboxEditFileResult,
  SandboxGlobResult,
  SandboxHealthResponse,
  SandboxListDirectoryResult,
  SandboxMoveFileResult,
  SandboxReadFileRawResult,
  SandboxReadFileResult,
  SandboxShellExecResult,
  SandboxShellOptions as SharedSandboxShellOptions,
  SandboxWorkspaceResetResult,
  SandboxWriteFileResult,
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

export interface SandboxEditFileOptions {
  target: string;
  replacement: string;
  replaceAll?: boolean;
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
  editFile?(
    filePath: string,
    input: SandboxEditFileOptions,
    options?: SandboxOperationOptions,
  ): Promise<SandboxEditFileResult>;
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
  browserDownload?(
    runId: string,
    input: {
      ref?: string;
      selector?: string;
      url?: string;
      savePath?: string;
      timeoutMs?: number;
    },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserDownloadResult>;
  browserUpload?(
    runId: string,
    input: {
      ref?: string;
      selector?: string;
      paths: string[];
      timeoutMs?: number;
    },
    options?: SandboxOperationOptions,
  ): Promise<SandboxBrowserUploadResult>;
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
