import { z } from "zod";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SandboxClientLike } from "./client.js";
import {
  MUSE_EDIT_TOOL_ALIAS,
  SANDBOX_TOOL_DEFINITIONS,
  SANDBOX_TOOL_NAMES,
  deleteFileArgsSchema,
  editFileArgsSchema,
  globArgsSchema,
  listDirArgsSchema,
  moveFileArgsSchema,
  readFileArgsSchema,
  runCommandArgsSchema,
  writeFileArgsSchema,
  type SandboxToolName,
} from "./tool-schemas.js";
import { SandboxToolRunner } from "./tool-runner.js";

export { SANDBOX_TOOL_NAMES, SANDBOX_TOOL_DEFINITIONS, type SandboxToolName };
export {
  MUSE_EDIT_TOOL_ALIAS,
  SANDBOX_READ_FILE_TOOL,
  SANDBOX_WRITE_FILE_TOOL,
  SANDBOX_EDIT_FILE_TOOL,
  SANDBOX_DELETE_FILE_TOOL,
  SANDBOX_MOVE_FILE_TOOL,
  SANDBOX_GLOB_TOOL,
  SANDBOX_LIST_DIR_TOOL,
  SANDBOX_RUN_COMMAND_TOOL,
} from "./tool-schemas.js";
export { SandboxToolRunner };
export {
  MAX_TOOL_INPUT_SUMMARY_LENGTH,
  MAX_TOOL_OUTPUT_CHARS,
  summarizeToolInput,
  type SandboxToolExecution,
} from "./tool-runner.js";

export function createSandboxAction(
  toolName: SandboxToolName,
  params: Record<string, unknown>,
): SentinelAction {
  const path = typeof params.path === "string" ? params.path : null;
  return {
    kind: "tool",
    target: "sandbox",
    method: toolName,
    path,
    params,
    access:
      toolName === SANDBOX_TOOL_NAMES.readFile ||
      toolName === SANDBOX_TOOL_NAMES.listDir ||
      toolName === SANDBOX_TOOL_NAMES.glob
        ? "read"
        : "write",
  };
}

/**
 * Exposes the Sandbox workspace RPC tools through the shared AgentTool
 * contract so the orchestrator can apply Sentinel policy decisions and
 * persist uniform RunStep records for every tool call.
 */
export function createSandboxAgentTools(
  sandbox: SandboxClientLike,
): AgentTool[] {
  const runner = new SandboxToolRunner(sandbox);
  const definitions = new Map(
    SANDBOX_TOOL_DEFINITIONS.map((definition) => [definition.name, definition]),
  );
  const descriptionFor = (name: SandboxToolName): string =>
    definitions.get(name)?.description ?? name;

  const wrap = (
    name: string,
    canonical: SandboxToolName,
    description: string,
    paramsSchema: z.ZodType<Record<string, unknown>>,
  ): AgentTool => ({
    name,
    description,
    paramsSchema,
    buildAction(params) {
      return createSandboxAction(canonical, params);
    },
    async execute(params, context) {
      const execution = await runner.execute(canonical, params, {
        signal: context.signal,
        ...(context.proxyAuth ? { proxyAuth: context.proxyAuth } : {}),
      });
      if (!execution.ok) {
        throw new ToolExecutionError(
          execution.error ?? `Sandbox tool ${name} failed`,
          execution.output,
        );
      }
      return execution.output;
    },
  });

  const specs: Array<[SandboxToolName, z.ZodType<Record<string, unknown>>]> = [
    [SANDBOX_TOOL_NAMES.listDir, listDirArgsSchema],
    [SANDBOX_TOOL_NAMES.readFile, readFileArgsSchema],
    [SANDBOX_TOOL_NAMES.writeFile, writeFileArgsSchema],
    [SANDBOX_TOOL_NAMES.editFile, editFileArgsSchema],
    [SANDBOX_TOOL_NAMES.deleteFile, deleteFileArgsSchema],
    [SANDBOX_TOOL_NAMES.moveFile, moveFileArgsSchema],
    [SANDBOX_TOOL_NAMES.glob, globArgsSchema],
    [SANDBOX_TOOL_NAMES.runCommand, runCommandArgsSchema],
  ];

  return [
    ...specs.map(([name, schema]) =>
      wrap(name, name, descriptionFor(name), schema),
    ),
    wrap(
      MUSE_EDIT_TOOL_ALIAS,
      SANDBOX_TOOL_NAMES.editFile,
      `Alias for ${SANDBOX_TOOL_NAMES.editFile}. ${descriptionFor(SANDBOX_TOOL_NAMES.editFile)}`,
      editFileArgsSchema,
    ),
  ];
}
