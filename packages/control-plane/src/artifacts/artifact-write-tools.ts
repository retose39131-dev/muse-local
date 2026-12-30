import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ArtifactDto } from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { pickString, toolErrorMessage as errorMessage } from "../agent/tool-utils.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { ArtifactService } from "./service.js";
import {
  ARTIFACT_TOOL_NAMES,
  artifactAction,
  pickFileNameParam,
  publishWorkspaceArtifact,
} from "./artifact-workspace-publish.js";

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
      "Create an interactive Space: write complete standalone HTML to the Sandbox workspace and publish it as a text/html Artifact in Library → Spaces. Interactive checkboxes/inputs/selects are automatically persisted across sessions, and Spaces can also read/write structured state via window.museSpace.getState(), window.museSpace.setState(obj), and window.museSpace.patchState(partial).",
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
      "Update an existing Document (Markdown/text) or interactive Space (HTML) Artifact in Library in place, updating its title and/or content, stored size and broadcasting an artifact.updated event. For HTML Spaces, preserve form control ids/names or window.museSpace state keys when editing so saved Owner progress stays intact.",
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
