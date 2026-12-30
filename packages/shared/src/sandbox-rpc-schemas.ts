import { z } from "zod";
import {
  sandboxArtifactDeleteRequestSchema,
  sandboxArtifactPublishRequestSchema,
  sandboxArtifactReadRequestSchema,
  sandboxFsDeleteRequestSchema,
  sandboxFsGlobRequestSchema,
  sandboxFsListRequestSchema,
  sandboxFsMoveRequestSchema,
  sandboxFsReadRawRequestSchema,
  sandboxFsReadRequestSchema,
  sandboxFsWriteRequestSchema,
  sandboxShellExecRequestSchema,
  sandboxWorkspaceResetRequestSchema,
} from "./sandbox-rpc-fs-schemas.js";
import {
  SANDBOX_BROWSER_CORE_RPC_METHODS,
  SANDBOX_BROWSER_CORE_RPC_REQUEST_SCHEMAS,
} from "./sandbox-rpc-browser-schemas.js";
import {
  sandboxBrowserDownloadRequestSchema,
  sandboxBrowserUploadRequestSchema,
} from "./sandbox-transfer-schemas.js";

export * from "./sandbox-rpc-fs-schemas.js";
export * from "./sandbox-rpc-browser-schemas.js";
export * from "./sandbox-transfer-schemas.js";

export const SANDBOX_RPC_METHODS = [
  "fs.read",
  "fs.readRaw",
  "fs.write",
  "fs.delete",
  "fs.move",
  "fs.glob",
  "fs.list",
  "shell.exec",
  ...SANDBOX_BROWSER_CORE_RPC_METHODS,
  "browser.download",
  "browser.upload",
  "artifact.publish",
  "artifact.read",
  "artifact.delete",
  "workspace.reset",
] as const;

export type SandboxRpcMethod = (typeof SANDBOX_RPC_METHODS)[number];

export const sandboxRpcRequestSchema = z.discriminatedUnion("method", [
  sandboxFsReadRequestSchema,
  sandboxFsReadRawRequestSchema,
  sandboxFsWriteRequestSchema,
  sandboxFsDeleteRequestSchema,
  sandboxFsMoveRequestSchema,
  sandboxFsGlobRequestSchema,
  sandboxFsListRequestSchema,
  sandboxShellExecRequestSchema,
  ...SANDBOX_BROWSER_CORE_RPC_REQUEST_SCHEMAS,
  sandboxBrowserDownloadRequestSchema,
  sandboxBrowserUploadRequestSchema,
  sandboxArtifactPublishRequestSchema,
  sandboxArtifactReadRequestSchema,
  sandboxArtifactDeleteRequestSchema,
  sandboxWorkspaceResetRequestSchema,
]);

export type SandboxRpcRequest = z.infer<typeof sandboxRpcRequestSchema>;
