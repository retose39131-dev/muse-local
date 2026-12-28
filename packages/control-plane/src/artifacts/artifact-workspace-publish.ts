import path from "node:path";
import type { ArtifactDto } from "@muse/shared";
import { ToolExecutionError } from "../agent/tools.js";
import { toolErrorMessage as errorMessage } from "../agent/tool-utils.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { ArtifactService } from "./service.js";

export const ARTIFACT_TOOL_NAMES = {
  list: "list_artifacts",
  read: "read_artifact",
  delete: "delete_artifact",
  createSpace: "create_space",
  createDocument: "create_document",
  update: "update_artifact",
} as const;

export function artifactAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
  extra: { path?: string | null } = {},
): SentinelAction {
  return {
    kind: "tool",
    target: "artifact",
    method,
    ...(extra.path !== undefined ? { path: extra.path } : {}),
    params,
    access,
  };
}

export function normalizeWorkspaceFileName(
  raw: string | null,
  fallbackBase: string,
  extension: string,
): string {
  const candidate = (raw?.trim() || fallbackBase).replace(/\\/g, "/");
  if (candidate.includes("\0")) {
    throw new ToolExecutionError(
      "INVALID_FILE_NAME: file name contains invalid characters",
    );
  }
  let normalized = path.posix.normalize(candidate);
  if (
    !normalized ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/") ||
    normalized.endsWith("/")
  ) {
    throw new ToolExecutionError(
      "INVALID_FILE_NAME: file must stay inside the Sandbox workspace",
    );
  }
  if (!normalized.toLowerCase().endsWith(extension.toLowerCase())) {
    normalized = `${normalized}${extension}`;
  }
  return normalized;
}

export interface PublishWorkspaceArtifactInput {
  artifacts: ArtifactService;
  sandbox: SandboxClientLike;
  threadId: string;
  runId: string;
  signal: AbortSignal;
  title: string;
  body: string;
  rawFileName: string | null;
  fallbackBase: string;
  extension: string;
  kindLabel: string;
}

export async function publishWorkspaceArtifact(
  input: PublishWorkspaceArtifactInput,
): Promise<ArtifactDto> {
  const filePath = normalizeWorkspaceFileName(
    input.rawFileName,
    input.fallbackBase,
    input.extension,
  );
  if (!input.sandbox.isConfigured()) {
    throw new ToolExecutionError(
      `SANDBOX_NOT_CONFIGURED: Sandbox is required to create a ${input.kindLabel}`,
    );
  }
  try {
    await input.sandbox.writeFile(filePath, input.body, {
      signal: input.signal,
    });
    return await input.artifacts.publish({
      path: filePath,
      title: input.title,
      threadId: input.threadId,
      runId: input.runId,
      signal: input.signal,
    });
  } catch (error) {
    throw new ToolExecutionError(errorMessage(error));
  }
}

export function pickFileNameParam(
  params: Record<string, unknown>,
): string | null {
  return typeof params.fileName === "string"
    ? params.fileName
    : typeof params.filename === "string"
      ? params.filename
      : null;
}
