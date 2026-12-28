import { z } from "zod";
import { isArtifactKind } from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { pickString, toolErrorMessage as errorMessage } from "../agent/tool-utils.js";
import { isTextMimeType } from "../sandbox/files.js";
import type { ArtifactService } from "./service.js";
import {
  ARTIFACT_TOOL_NAMES,
  artifactAction,
} from "./artifact-workspace-publish.js";

export {
  ARTIFACT_TOOL_NAMES,
  artifactAction,
  normalizeWorkspaceFileName,
  publishWorkspaceArtifact,
} from "./artifact-workspace-publish.js";
export type { PublishWorkspaceArtifactInput } from "./artifact-workspace-publish.js";
export {
  createCreateDocumentTool,
  createCreateSpaceTool,
  createDeleteArtifactTool,
  createUpdateArtifactTool,
} from "./artifact-write-tools.js";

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
