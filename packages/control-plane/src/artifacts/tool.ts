import { z } from "zod";
import {
  MAX_ARTIFACT_TITLE_LENGTH,
  SANDBOX_MAX_PATH_LENGTH,
} from "@muse/shared";
import {
  ToolExecutionError,
  type AgentTool,
} from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { ArtifactService } from "./service.js";

export const PUBLISH_ARTIFACT_TOOL_NAME = "publish_artifact";

const publishArtifactParamsSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1, "Path is required")
    .max(SANDBOX_MAX_PATH_LENGTH, "Path is too long"),
  title: z
    .string()
    .trim()
    .min(1, "Title cannot be empty")
    .max(MAX_ARTIFACT_TITLE_LENGTH, "Title is too long")
    .optional(),
});

export function createPublishArtifactTool(
  artifacts: ArtifactService,
): AgentTool {
  return {
    name: PUBLISH_ARTIFACT_TOOL_NAME,
    description:
      "Publish a file from the Sandbox workspace into the persistent Artifact Library so the Owner can preview and download it in the chat stream and Library.",
    paramsSchema: publishArtifactParamsSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "sandbox",
        method: PUBLISH_ARTIFACT_TOOL_NAME,
        path: typeof params.path === "string" ? params.path : null,
        params,
        access: "read",
      };
    },
    async execute(params, context) {
      try {
        const artifact = await artifacts.publish({
          path: String(params.path),
          ...(typeof params.title === "string" ? { title: params.title } : {}),
          threadId: context.threadId,
          runId: context.runId,
          signal: context.signal,
        });
        return artifact;
      } catch (error) {
        const code =
          error &&
          typeof error === "object" &&
          "code" in error &&
          typeof (error as { code?: unknown }).code === "string"
            ? (error as { code: string }).code
            : null;
        const message = error instanceof Error ? error.message : String(error);
        throw new ToolExecutionError(
          code ? `${code}: ${message}` : message,
        );
      }
    },
  };
}
