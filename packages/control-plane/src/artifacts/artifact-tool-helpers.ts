import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { isArtifactKind, type ArtifactDto } from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { pickString, toolErrorMessage as errorMessage } from "../agent/tool-utils.js";
import { isTextMimeType } from "../sandbox/files.js";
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

export async function publishWorkspaceArtifact(input: {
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
}): Promise<ArtifactDto> {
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

function pickFileNameParam(params: Record<string, unknown>): string | null {
  return typeof params.fileName === "string"
    ? params.fileName
    : typeof params.filename === "string"
      ? params.filename
      : null;
}

export function createListArtifactsTool(artifacts: ArtifactService): AgentTool {
  return {
    name: ARTIFACT_TOOL_NAMES.list,
    description:
      "List published Artifacts in the Library with optional kind, keyword and Thread filters.",
    paramsSchema: z.object({
      kind: z.string().trim().max(40).optional(),
      q: z.string().trim().max(200).optional(),
      query: z.string().trim().max(200).optional(),
      threadId: z.string().trim().max(200).optional(),
    }),
    buildAction(params) {
      return artifactAction("list_artifacts", "read", params);
    },
    describeStep(_params, result) {
      if (
        result &&
        typeof result === "object" &&
        Array.isArray((result as Record<string, unknown>).artifacts)
      ) {
        return `找到 ${
          ((result as Record<string, unknown>).artifacts as unknown[]).length
        } 个产物`;
      }
      return "列出产物";
    },
    async execute(params) {
      const kindRaw = typeof params.kind === "string" ? params.kind.trim() : "";
      if (kindRaw && !isArtifactKind(kindRaw)) {
        throw new ToolExecutionError(
          `INVALID_ARTIFACT_KIND: Unsupported Artifact kind "${kindRaw}"`,
        );
      }
      const kind = kindRaw && isArtifactKind(kindRaw) ? kindRaw : undefined;
      const q =
        typeof params.q === "string"
          ? params.q
          : typeof params.query === "string"
            ? params.query
            : undefined;
      const list = artifacts.list({
        ...(kind ? { kind } : {}),
        ...(q ? { q } : {}),
        ...(typeof params.threadId === "string" && params.threadId.trim()
          ? { threadId: params.threadId.trim() }
          : {}),
      });
      return {
        artifacts: list,
        count: list.length,
        summary: `找到 ${list.length} 个产物`,
      };
    },
  };
}

export function createReadArtifactTool(artifacts: ArtifactService): AgentTool {
  return {
    name: ARTIFACT_TOOL_NAMES.read,
    description:
      "Read an Artifact's metadata and, for text artifacts (Markdown, code, CSV, HTML), a bounded text excerpt of its content.",
    paramsSchema: z.object({
      artifactId: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
      maxChars: z.number().int().min(100).max(50_000).optional(),
    }),
    buildAction(params) {
      return artifactAction("read_artifact", "read", params);
    },
    describeStep(_params, result) {
      const artifact =
        result && typeof result === "object"
          ? (result as { artifact?: { title?: string } }).artifact
          : undefined;
      if (artifact?.title) return `读取产物「${artifact.title}」`;
      return "读取产物";
    },
    async execute(params, context) {
      const artifactId = pickString(params, ["artifactId", "id"]);
      if (!artifactId) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: artifactId is required",
        );
      }
      const maxChars =
        typeof params.maxChars === "number" ? params.maxChars : 20_000;
      try {
        const loaded = await artifacts.readContent(artifactId, {
          signal: context.signal,
        });
        const mime = loaded.artifact.mimeType.toLowerCase();
        const isBinary = !isTextMimeType(mime);
        if (isBinary) {
          return {
            artifact: loaded.artifact,
            content: null,
            text: null,
            isBinary: true,
            truncated: false,
            summary: `读取产物「${loaded.artifact.title}」（二进制元信息）`,
          };
        }
        const raw = loaded.bytes.toString("utf8");
        const truncated = raw.length > maxChars;
        const content = truncated ? raw.slice(0, maxChars) : raw;
        return {
          artifact: loaded.artifact,
          content,
          text: content,
          isBinary: false,
          truncated,
          summary: `读取产物「${loaded.artifact.title}」${
            truncated ? "（内容已截断）" : ""
          }`,
        };
      } catch (error) {
        throw new ToolExecutionError(errorMessage(error));
      }
    },
  };
}

export function createDeleteArtifactTool(artifacts: ArtifactService): AgentTool {
  return {
    name: ARTIFACT_TOOL_NAMES.delete,
    description:
      "Permanently delete an Artifact from the Library and its stored Sandbox artifact file.",
    paramsSchema: z.object({
      artifactId: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
    }),
    buildAction(params) {
      return artifactAction("delete_artifact", "write", params);
    },
    describeStep(_params, result) {
      const title =
        result && typeof result === "object"
          ? (result as { title?: string }).title
          : undefined;
      return title ? `已删除产物「${title}」` : "删除产物";
    },
    async execute(params) {
      const artifactId = pickString(params, ["artifactId", "id"]);
      if (!artifactId) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: artifactId is required",
        );
      }
      try {
        const existing = artifacts.get(artifactId);
        await artifacts.delete(artifactId);
        return {
          deleted: true,
          artifactId,
          id: artifactId,
          title: existing.title,
          summary: `已删除产物「${existing.title}」`,
        };
      } catch (error) {
        throw new ToolExecutionError(errorMessage(error));
      }
    },
  };
}

export function createCreateSpaceTool(
  artifacts: ArtifactService,
  sandbox: SandboxClientLike,
): AgentTool {
  return {
    name: ARTIFACT_TOOL_NAMES.createSpace,
    description:
      "Create an interactive Space: write complete standalone HTML to the Sandbox workspace and publish it as a text/html Artifact in Library → Spaces so the Owner can preview and interact with it immediately.",
    paramsSchema: z.object({
      title: z.string().trim().min(1).max(200),
      html: z.string().min(1).max(2_000_000),
      fileName: z.string().trim().max(255).optional(),
      filename: z.string().trim().max(255).optional(),
    }),
    buildAction(params) {
      return artifactAction("create_space", "write", params);
    },
    describeStep(params, result) {
      const title = typeof params.title === "string" ? params.title : "";
      const artifact = result as Partial<ArtifactDto> | undefined;
      if (artifact && typeof artifact.title === "string") {
        return `已创建空间「${artifact.title}」并发布为产物`;
      }
      return title ? `创建空间「${title}」` : "创建空间";
    },
    async execute(params, context) {
      const title = typeof params.title === "string" ? params.title.trim() : "";
      const html = typeof params.html === "string" ? params.html : "";
      if (!title || !html) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: title and html are required",
        );
      }
      return publishWorkspaceArtifact({
        artifacts,
        sandbox,
        threadId: context.threadId,
        runId: context.runId,
        signal: context.signal,
        title,
        body: html,
        rawFileName: pickFileNameParam(params),
        fallbackBase: `space-${randomUUID().slice(0, 8)}.html`,
        extension: ".html",
        kindLabel: "Space",
      });
    },
  };
}

export function createCreateDocumentTool(
  artifacts: ArtifactService,
  sandbox: SandboxClientLike,
): AgentTool {
  return {
    name: ARTIFACT_TOOL_NAMES.createDocument,
    description:
      "Create a Document: write Markdown content to the Sandbox workspace and publish it as a text/markdown Artifact in Library → Documents so the Owner can preview and download it immediately.",
    paramsSchema: z.object({
      title: z.string().trim().min(1).max(200),
      content: z.string().min(1).max(2_000_000),
      fileName: z.string().trim().max(255).optional(),
      filename: z.string().trim().max(255).optional(),
    }),
    buildAction(params) {
      return artifactAction("create_document", "write", params);
    },
    describeStep(params, result) {
      const title = typeof params.title === "string" ? params.title : "";
      const artifact = result as Partial<ArtifactDto> | undefined;
      if (artifact && typeof artifact.title === "string") {
        return `已创建文档「${artifact.title}」并发布为产物`;
      }
      return title ? `创建文档「${title}」` : "创建文档";
    },
    async execute(params, context) {
      const title = typeof params.title === "string" ? params.title.trim() : "";
      const content = typeof params.content === "string" ? params.content : "";
      if (!title || !content) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: title and content are required",
        );
      }
      return publishWorkspaceArtifact({
        artifacts,
        sandbox,
        threadId: context.threadId,
        runId: context.runId,
        signal: context.signal,
        title,
        body: content,
        rawFileName: pickFileNameParam(params),
        fallbackBase: `document-${randomUUID().slice(0, 8)}.md`,
        extension: ".md",
        kindLabel: "Document",
      });
    },
  };
}

export function createUpdateArtifactTool(artifacts: ArtifactService): AgentTool {
  return {
    name: ARTIFACT_TOOL_NAMES.update,
    description:
      "Update an existing Document (Markdown/text) or interactive Space (HTML) Artifact in Library in place, updating its title and/or content, stored size and broadcasting an artifact.updated event.",
    paramsSchema: z.object({
      artifactId: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
      title: z.string().trim().min(1).max(200).optional(),
      content: z.string().min(1).max(2_000_000).optional(),
    }),
    buildAction(params) {
      return artifactAction("update_artifact", "write", params);
    },
    describeStep(_params, result) {
      const artifact = result as Partial<ArtifactDto> | undefined;
      if (artifact && typeof artifact.title === "string") {
        return `已更新产物「${artifact.title}」`;
      }
      return "更新产物";
    },
    async execute(params, context) {
      const artifactId = pickString(params, ["artifactId", "id"]);
      if (!artifactId) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: artifactId is required",
        );
      }
      const title =
        typeof params.title === "string" ? params.title.trim() : undefined;
      const content =
        typeof params.content === "string" ? params.content : undefined;
      if (!title && content === undefined) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: title or content is required",
        );
      }
      try {
        return await artifacts.update(artifactId, {
          ...(title ? { title } : {}),
          ...(content !== undefined ? { content } : {}),
          signal: context.signal,
        });
      } catch (error) {
        throw new ToolExecutionError(errorMessage(error));
      }
    },
  };
}
