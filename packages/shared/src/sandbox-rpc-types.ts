import type {
  SandboxBrowserClearCookiesResult,
  SandboxBrowserCloseTabResult,
  SandboxBrowserScreenshotResult,
  SandboxBrowserSnapshotResult,
  SandboxBrowserStateResult,
  SandboxBrowserTabsResult,
  SandboxBrowserTakeoverLockResult,
  SandboxBrowserTakeoverReleaseResult,
  SandboxBrowserThumbnailResult,
} from "./sandbox-browser-types.js";
import type {
  SandboxBrowserDownloadResult,
  SandboxBrowserUploadResult,
} from "./sandbox-transfer-schemas.js";

export interface SandboxReadFileResult {
  path: string;
  content: string;
  size: number;
  truncated: boolean;
}

export interface SandboxReadFileRawResult {
  path: string;
  contentBase64: string;
  size: number;
  truncated: boolean;
}

export interface SandboxWriteFileResult {
  path: string;
  bytesWritten: number;
}

export interface SandboxEditFileResult {
  path: string;
  replacements: number;
  bytesWritten: number;
  firstChangedLine: number;
  lastChangedLine: number;
}

export interface SandboxDeleteFileResult {
  path: string;
  deleted: boolean;
}

export interface SandboxMoveFileResult {
  from: string;
  to: string;
  moved: boolean;
}

export interface SandboxGlobResult {
  path: string;
  pattern: string;
  matches: string[];
}

export type SandboxEntryKind = "file" | "directory" | "symlink" | "other";

export interface SandboxDirectoryEntry {
  name: string;
  kind: SandboxEntryKind;
  size: number | null;
}

export interface SandboxListDirectoryResult {
  path: string;
  entries: SandboxDirectoryEntry[];
}

export interface SandboxShellExecResult {
  command: string;
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
}

export interface SandboxArtifactPublishResult {
  artifactId: string;
  size: number;
}

export interface SandboxArtifactReadResult {
  artifactId: string;
  contentBase64: string;
  size: number;
}

export interface SandboxArtifactDeleteResult {
  artifactId: string;
  deleted: boolean;
}

export interface SandboxWorkspaceResetResult {
  cleared: true;
  browserProfileCleared: boolean;
  artifactsPreserved: true;
}

export type SandboxRpcResult =
  | SandboxReadFileResult
  | SandboxReadFileRawResult
  | SandboxWriteFileResult
  | SandboxEditFileResult
  | SandboxDeleteFileResult
  | SandboxMoveFileResult
  | SandboxGlobResult
  | SandboxListDirectoryResult
  | SandboxShellExecResult
  | SandboxBrowserSnapshotResult
  | SandboxBrowserScreenshotResult
  | SandboxBrowserStateResult
  | SandboxBrowserCloseTabResult
  | SandboxBrowserTabsResult
  | SandboxBrowserThumbnailResult
  | SandboxBrowserClearCookiesResult
  | SandboxBrowserTakeoverLockResult
  | SandboxBrowserTakeoverReleaseResult
  | SandboxBrowserDownloadResult
  | SandboxBrowserUploadResult
  | SandboxArtifactPublishResult
  | SandboxArtifactReadResult
  | SandboxArtifactDeleteResult
  | SandboxWorkspaceResetResult;

export interface SandboxFileContentResponse {
  path: string;
  isBinary: boolean;
  mimeType: string;
  size: number;
  truncated: boolean;
  content?: string;
}

export interface SandboxResetResponse {
  cleared: true;
  browserProfileCleared: boolean;
  artifactsPreserved: true;
}

export interface SandboxRpcSuccess<T = SandboxRpcResult> {
  ok: true;
  result: T;
}

export interface SandboxRpcFailure {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export type SandboxRpcResponse = SandboxRpcSuccess | SandboxRpcFailure;
