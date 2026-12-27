import { z } from "zod";

export const SANDBOX_RPC_METHODS = [
  "fs.read",
  "fs.readRaw",
  "fs.write",
  "fs.delete",
  "fs.move",
  "fs.glob",
  "fs.list",
  "shell.exec",
  "browser.navigate",
  "browser.read",
  "browser.snapshot",
  "browser.click",
  "browser.fill",
  "browser.scroll",
  "browser.back",
  "browser.tabs",
  "browser.wait",
  "browser.keyboard",
  "browser.screenshot",
  "browser.thumbnail",
  "browser.clearCookies",
  "browser.state",
  "browser.closeTab",
  "browser.takeover.lock",
  "browser.takeover.release",
  "artifact.publish",
  "artifact.read",
  "artifact.delete",
  "workspace.reset",
] as const;

export type SandboxRpcMethod = (typeof SANDBOX_RPC_METHODS)[number];

export const SANDBOX_MAX_PATH_LENGTH = 4_096;
export const SANDBOX_MAX_COMMAND_LENGTH = 20_000;
export const SANDBOX_MAX_READ_BYTES = 256 * 1024;
export const SANDBOX_MAX_RAW_READ_BYTES = 25 * 1024 * 1024;
export const SANDBOX_MAX_WRITE_BYTES = 1024 * 1024;
export const SANDBOX_MAX_COMMAND_OUTPUT_BYTES = 64 * 1024;
export const SANDBOX_DEFAULT_COMMAND_TIMEOUT_MS = 10_000;
export const SANDBOX_MAX_COMMAND_TIMEOUT_MS = 30_000;
export const SANDBOX_MAX_BROWSER_SELECTOR_LENGTH = 2_000;
export const SANDBOX_MAX_BROWSER_VALUE_LENGTH = 20_000;
export const SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS = 15_000;
export const SANDBOX_DEFAULT_BROWSER_IDLE_TIMEOUT_MS = 5 * 60_000;
export const SANDBOX_MAX_BROWSER_TIMEOUT_MS = 60_000;
export const SANDBOX_MAX_ARTIFACT_BYTES = 25 * 1024 * 1024;
export const SANDBOX_MAX_ARTIFACT_ID_LENGTH = 120;

const pathSchema = z
  .string()
  .min(1, "Path is required")
  .max(SANDBOX_MAX_PATH_LENGTH, "Path is too long");

const artifactIdSchema = z
  .string()
  .trim()
  .min(1, "Artifact id is required")
  .max(SANDBOX_MAX_ARTIFACT_ID_LENGTH, "Artifact id is too long")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Artifact id is invalid");

export const sandboxFsReadRequestSchema = z.object({
  method: z.literal("fs.read"),
  path: pathSchema,
});

export const sandboxFsReadRawRequestSchema = z.object({
  method: z.literal("fs.readRaw"),
  path: pathSchema,
});

export const sandboxFsWriteRequestSchema = z.object({
  method: z.literal("fs.write"),
  path: pathSchema,
  content: z.string(),
  encoding: z.enum(["utf8", "base64"]).optional(),
});

export const sandboxFsDeleteRequestSchema = z.object({
  method: z.literal("fs.delete"),
  path: pathSchema,
});

export const sandboxFsMoveRequestSchema = z.object({
  method: z.literal("fs.move"),
  from: pathSchema,
  to: pathSchema,
});

export const sandboxFsGlobRequestSchema = z.object({
  method: z.literal("fs.glob"),
  pattern: z
    .string()
    .trim()
    .min(1, "Pattern is required")
    .max(1_024, "Pattern is too long"),
  path: pathSchema.optional().default("."),
});

export const sandboxFsListRequestSchema = z.object({
  method: z.literal("fs.list"),
  path: pathSchema.default("."),
});

export const sandboxProxyAuthSchema = z.object({
  username: z.string().trim().min(1, "Proxy username is required").max(64),
  password: z.string().min(1, "Proxy password is required").max(256),
});

export type SandboxProxyAuth = z.infer<typeof sandboxProxyAuthSchema>;

export interface SandboxShellOptions {
  timeoutMs?: number;
  proxyAuth?: SandboxProxyAuth;
}

export const sandboxShellExecRequestSchema = z.object({
  method: z.literal("shell.exec"),
  command: z
    .string()
    .trim()
    .min(1, "Command is required")
    .max(SANDBOX_MAX_COMMAND_LENGTH, "Command is too long"),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .max(300_000)
    .optional(),
  proxyAuth: sandboxProxyAuthSchema.optional(),
});

const browserRunIdSchema = z
  .string()
  .trim()
  .min(1, "runId is required")
  .max(120, "runId is too long");

const browserUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(2_048, "URL is too long")
  .refine(
    (value) => /^https?:\/\/\S+$/i.test(value),
    "URL must use http or https",
  );

const browserTimeoutSchema = z
  .number()
  .int()
  .positive()
  .max(SANDBOX_MAX_BROWSER_TIMEOUT_MS)
  .optional();

const browserSelectorSchema = z
  .string()
  .trim()
  .min(1, "selector is required")
  .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long");

export const SANDBOX_BROWSER_REF_PATTERN = /^(?:\[?ref=)?e\d+\]?$/i;

export const browserRefSchema = z
  .string()
  .trim()
  .min(2, "ref is required")
  .max(32, "ref is too long")
  .regex(SANDBOX_BROWSER_REF_PATTERN, "ref must look like e12 or [ref=e12]");

export function normalizeBrowserRef(raw: string): string {
  const match = /^(?:\[?ref=)?(e\d+)\]?$/i.exec(raw.trim());
  if (!match) {
    throw new Error("Invalid browser element ref");
  }
  return match[1]!.toLowerCase();
}

export const sandboxBrowserNavigateRequestSchema = z.object({
  method: z.literal("browser.navigate"),
  runId: browserRunIdSchema,
  url: browserUrlSchema,
  waitUntil: z.enum(["load", "domcontentloaded", "networkidle"]).optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserReadRequestSchema = z.object({
  method: z.literal("browser.read"),
  runId: browserRunIdSchema,
});

export const sandboxBrowserSnapshotRequestSchema = z.object({
  method: z.literal("browser.snapshot"),
  runId: browserRunIdSchema,
});

export const sandboxBrowserClickRequestSchema = z.object({
  method: z.literal("browser.click"),
  runId: browserRunIdSchema,
  selector: browserSelectorSchema.optional(),
  ref: browserRefSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserFillRequestSchema = z.object({
  method: z.literal("browser.fill"),
  runId: browserRunIdSchema,
  selector: browserSelectorSchema.optional(),
  ref: browserRefSchema.optional(),
  value: z
    .string()
    .max(SANDBOX_MAX_BROWSER_VALUE_LENGTH, "value is too long"),
  submit: z.boolean().optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserScrollRequestSchema = z.object({
  method: z.literal("browser.scroll"),
  runId: browserRunIdSchema,
  deltaX: z.number().finite().min(-50_000).max(50_000).optional(),
  deltaY: z.number().finite().min(-50_000).max(50_000).optional(),
  selector: browserSelectorSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserBackRequestSchema = z.object({
  method: z.literal("browser.back"),
  runId: browserRunIdSchema,
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserTabsRequestSchema = z.object({
  method: z.literal("browser.tabs"),
  runId: browserRunIdSchema,
  action: z.enum(["list", "switch", "close"]),
  targetRunId: browserRunIdSchema.optional(),
});

export const sandboxBrowserWaitRequestSchema = z.object({
  method: z.literal("browser.wait"),
  runId: browserRunIdSchema,
  ms: z.number().int().positive().max(60_000).optional(),
  selector: browserSelectorSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserKeyboardRequestSchema = z.object({
  method: z.literal("browser.keyboard"),
  runId: browserRunIdSchema,
  key: z.string().trim().min(1).max(64).optional(),
  text: z.string().max(SANDBOX_MAX_BROWSER_VALUE_LENGTH).optional(),
  selector: browserSelectorSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserThumbnailRequestSchema = z.object({
  method: z.literal("browser.thumbnail"),
  runId: browserRunIdSchema.optional(),
});

export const sandboxBrowserClearCookiesRequestSchema = z.object({
  method: z.literal("browser.clearCookies"),
});

export const sandboxBrowserScreenshotRequestSchema = z.object({
  method: z.literal("browser.screenshot"),
  runId: browserRunIdSchema,
  path: z.string().trim().min(1).max(1_024).optional(),
});

export const sandboxBrowserStateRequestSchema = z.object({
  method: z.literal("browser.state"),
});

export const sandboxBrowserCloseTabRequestSchema = z.object({
  method: z.literal("browser.closeTab"),
  runId: browserRunIdSchema,
});

export const sandboxBrowserTakeoverLockRequestSchema = z.object({
  method: z.literal("browser.takeover.lock"),
});

export const sandboxBrowserTakeoverReleaseRequestSchema = z.object({
  method: z.literal("browser.takeover.release"),
});

export const sandboxArtifactPublishRequestSchema = z.object({
  method: z.literal("artifact.publish"),
  artifactId: artifactIdSchema,
  path: pathSchema,
});

export const sandboxArtifactReadRequestSchema = z.object({
  method: z.literal("artifact.read"),
  artifactId: artifactIdSchema,
});

export const sandboxArtifactDeleteRequestSchema = z.object({
  method: z.literal("artifact.delete"),
  artifactId: artifactIdSchema,
});

export const sandboxWorkspaceResetRequestSchema = z.object({
  method: z.literal("workspace.reset"),
  clearBrowserProfile: z.boolean().optional(),
});

export const sandboxRpcRequestSchema = z.discriminatedUnion("method", [
  sandboxFsReadRequestSchema,
  sandboxFsReadRawRequestSchema,
  sandboxFsWriteRequestSchema,
  sandboxFsDeleteRequestSchema,
  sandboxFsMoveRequestSchema,
  sandboxFsGlobRequestSchema,
  sandboxFsListRequestSchema,
  sandboxShellExecRequestSchema,
  sandboxBrowserNavigateRequestSchema,
  sandboxBrowserReadRequestSchema,
  sandboxBrowserSnapshotRequestSchema,
  sandboxBrowserClickRequestSchema,
  sandboxBrowserFillRequestSchema,
  sandboxBrowserScrollRequestSchema,
  sandboxBrowserBackRequestSchema,
  sandboxBrowserTabsRequestSchema,
  sandboxBrowserWaitRequestSchema,
  sandboxBrowserKeyboardRequestSchema,
  sandboxBrowserThumbnailRequestSchema,
  sandboxBrowserClearCookiesRequestSchema,
  sandboxBrowserScreenshotRequestSchema,
  sandboxBrowserStateRequestSchema,
  sandboxBrowserCloseTabRequestSchema,
  sandboxBrowserTakeoverLockRequestSchema,
  sandboxBrowserTakeoverReleaseRequestSchema,
  sandboxArtifactPublishRequestSchema,
  sandboxArtifactReadRequestSchema,
  sandboxArtifactDeleteRequestSchema,
  sandboxWorkspaceResetRequestSchema,
]);

export type SandboxRpcRequest = z.infer<typeof sandboxRpcRequestSchema>;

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

export const SANDBOX_BROWSER_A11Y_STATE_KEYS = [
  "active",
  "checked",
  "disabled",
  "expanded",
  "invalid",
  "level",
  "pressed",
  "required",
  "selected",
] as const;
export type SandboxBrowserA11yStateKey =
  (typeof SANDBOX_BROWSER_A11Y_STATE_KEYS)[number];
export type SandboxBrowserA11yStateValue = boolean | number;

export interface SandboxBrowserA11yNode {
  role: string;
  name: string | null;
  value: string | null;
  ref: string | null;
  states: Partial<
    Record<SandboxBrowserA11yStateKey, SandboxBrowserA11yStateValue>
  >;
  children: SandboxBrowserA11yNode[];
}

export interface SandboxBrowserA11ySnapshot {
  nodes: SandboxBrowserA11yNode[];
  text: string;
}

export interface SandboxBrowserSnapshotResult {
  runId: string;
  url: string;
  title: string;
  text: string;
  status: number | null;
  accessibility?: SandboxBrowserA11ySnapshot;
}

export interface SandboxBrowserScreenshotResult {
  path: string;
  mimeType: "image/png";
  bytes: number;
  url: string;
  title: string;
}

export interface SandboxBrowserTabState {
  runId: string;
  url: string;
  title: string;
}

export interface SandboxBrowserStateResult {
  available: boolean;
  activeRunId: string | null;
  url: string;
  title: string;
  takeoverLocked: boolean;
  tabs: SandboxBrowserTabState[];
}

export interface SandboxBrowserTakeoverLockResult {
  locked: boolean;
  state: SandboxBrowserStateResult;
}

export interface SandboxBrowserTakeoverReleaseResult {
  locked: boolean;
  page: SandboxBrowserSnapshotResult | null;
  state: SandboxBrowserStateResult;
}

export interface SandboxBrowserCloseTabResult {
  runId: string;
  closed: boolean;
}

export interface SandboxBrowserTabsResult {
  action: "list" | "switch" | "close";
  activeRunId: string | null;
  tabs: SandboxBrowserTabState[];
  snapshot: SandboxBrowserSnapshotResult | null;
}

export interface SandboxBrowserThumbnailResult {
  runId: string;
  url: string;
  title: string;
  mimeType: "image/jpeg";
  base64: string;
}

export interface SandboxBrowserClearCookiesResult {
  cleared: true;
  closed: boolean;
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
  | SandboxArtifactPublishResult
  | SandboxArtifactReadResult
  | SandboxArtifactDeleteResult
  | SandboxWorkspaceResetResult;

export const sandboxFileWriteRequestSchema = z.object({
  path: pathSchema,
  content: z.string().max(SANDBOX_MAX_WRITE_BYTES * 4),
});

export type SandboxFileWriteRequest = z.infer<
  typeof sandboxFileWriteRequestSchema
>;

export interface SandboxFileContentResponse {
  path: string;
  isBinary: boolean;
  mimeType: string;
  size: number;
  truncated: boolean;
  content?: string;
}

export const sandboxResetRequestSchema = z.object({
  clearBrowserProfile: z.boolean().optional(),
});

export type SandboxResetRequest = z.infer<typeof sandboxResetRequestSchema>;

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

export const sandboxRpcFailureSchema = z.object({
  ok: false,
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});
