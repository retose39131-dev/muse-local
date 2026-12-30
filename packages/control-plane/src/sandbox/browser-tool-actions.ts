import type { SandboxBrowserSnapshotResult } from "@muse/shared";
import { ToolExecutionError, type AgentToolContext } from "../agent/tools.js";
import type { WebsiteCredentialService } from "../credentials/service.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SandboxClientLike } from "./client.js";
import { BROWSER_TOOL_NAMES, type BrowserToolName } from "./browser-tool-schemas.js";
import { describeError, formatSnapshot } from "./browser-snapshot-format.js";

export interface BrowserToolExecutionDeps {
  sandbox: SandboxClientLike;
  credentials?: WebsiteCredentialService;
  notifyState: () => Promise<void>;
}

export type BrowserToolExecutionContext = Pick<
  AgentToolContext,
  "runId" | "signal"
>;

function browserActionPath(
  toolName: BrowserToolName,
  params: Record<string, unknown>,
): string | null {
  if (typeof params.url === "string" && params.url.trim().length > 0) {
    return params.url.trim();
  }
  if (
    toolName === BROWSER_TOOL_NAMES.download &&
    typeof params.savePath === "string" &&
    params.savePath.trim().length > 0
  ) {
    return params.savePath.trim();
  }
  if (toolName === BROWSER_TOOL_NAMES.upload && Array.isArray(params.paths)) {
    const joined = params.paths
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .map((entry) => entry.trim())
      .join(", ");
    if (joined) return joined;
  }
  return null;
}

export function browserAction(
  toolName: BrowserToolName,
  params: Record<string, unknown>,
  credentials?: WebsiteCredentialService,
): SentinelAction {
  const base: SentinelAction = {
    kind: "tool",
    target: "browser",
    method: toolName,
    path: browserActionPath(toolName, params),
    params,
    access:
      toolName === BROWSER_TOOL_NAMES.read ||
      toolName === BROWSER_TOOL_NAMES.snapshot ||
      toolName === BROWSER_TOOL_NAMES.screenshot ||
      toolName === BROWSER_TOOL_NAMES.listCredentials
        ? "read"
        : "write",
  };
  if (toolName === BROWSER_TOOL_NAMES.fillCredential && credentials) {
    const credentialId =
      typeof params.credentialId === "string" ? params.credentialId.trim() : "";
    const summary = credentialId ? credentials.getSummary(credentialId) : null;
    if (summary) {
      return {
        ...base,
        path: credentialId,
        params: {
          ...params,
          url: summary.url,
          credentialName: summary.name,
          credentialHost: summary.host,
          username: summary.username,
        },
      };
    }
  }
  return base;
}

export async function executeBrowserSnapshot(
  operation: () => Promise<SandboxBrowserSnapshotResult>,
  notifyState: () => Promise<void>,
): Promise<string> {
  try {
    const result = await operation();
    await notifyState();
    return formatSnapshot(result);
  } catch (error) {
    throw new ToolExecutionError(describeError(error));
  }
}
