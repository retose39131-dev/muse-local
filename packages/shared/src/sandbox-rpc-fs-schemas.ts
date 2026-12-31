import { z } from "zod";

export const SANDBOX_MAX_PATH_LENGTH = 4_096;
export const SANDBOX_MAX_COMMAND_LENGTH = 20_000;
export const SANDBOX_MAX_READ_BYTES = 256 * 1024;
export const SANDBOX_MAX_RAW_READ_BYTES = 25 * 1024 * 1024;
export const SANDBOX_MAX_WRITE_BYTES = 1024 * 1024;
export const SANDBOX_MAX_COMMAND_OUTPUT_BYTES = 64 * 1024;
export const SANDBOX_DEFAULT_COMMAND_TIMEOUT_MS = 10_000;
export const SANDBOX_MAX_COMMAND_TIMEOUT_MS = 30_000;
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

export const sandboxFsEditRequestSchema = z.object({
  method: z.literal("fs.edit"),
  path: pathSchema,
  target: z.string().min(1, "Target is required"),
  replacement: z.string(),
  replaceAll: z.boolean().optional(),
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

export const SANDBOX_FS_RPC_METHODS = [
  "fs.read",
  "fs.readRaw",
  "fs.write",
  "fs.edit",
  "fs.delete",
  "fs.move",
  "fs.glob",
  "fs.list",
] as const;

export const SANDBOX_FS_RPC_REQUEST_SCHEMAS = [
  sandboxFsReadRequestSchema,
  sandboxFsReadRawRequestSchema,
  sandboxFsWriteRequestSchema,
  sandboxFsEditRequestSchema,
  sandboxFsDeleteRequestSchema,
  sandboxFsMoveRequestSchema,
  sandboxFsGlobRequestSchema,
  sandboxFsListRequestSchema,
] as const;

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
  timeoutMs: z.number().int().positive().max(300_000).optional(),
  proxyAuth: sandboxProxyAuthSchema.optional(),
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

export const sandboxFileWriteRequestSchema = z.object({
  path: pathSchema,
  content: z.string().max(SANDBOX_MAX_WRITE_BYTES * 4),
});

export type SandboxFileWriteRequest = z.infer<
  typeof sandboxFileWriteRequestSchema
>;

export const sandboxResetRequestSchema = z.object({
  clearBrowserProfile: z.boolean().optional(),
});

export type SandboxResetRequest = z.infer<typeof sandboxResetRequestSchema>;

export const sandboxRpcFailureSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});
