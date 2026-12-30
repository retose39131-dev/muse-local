import type { AgentTool } from "../agent/tools.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { WebsiteCredentialService } from "../credentials/service.js";
import {
  browserAction,
  executeBrowserTool,
} from "./browser-tool-handlers.js";
import {
  BROWSER_TOOL_DEFINITIONS,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_NAMES_LIST,
  BROWSER_TOOL_SCHEMAS,
  type BrowserToolName,
} from "./browser-tool-schemas.js";
import type { SandboxClientLike } from "./client.js";

export {
  BROWSER_TOOL_DEFINITIONS,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_NAMES_LIST,
};
export type { BrowserToolName };

export interface CreateBrowserToolsOptions {
  browserSession?: BrowserSessionService;
  credentials?: WebsiteCredentialService;
  onStateChange?: () => Promise<unknown> | unknown;
}

export function createBrowserAgentTools(
  sandbox: SandboxClientLike,
  options: CreateBrowserToolsOptions = {},
): AgentTool[] {
  const notifyState = async (): Promise<void> => {
    try {
      if (options.browserSession) {
        await options.browserSession.broadcastState();
      } else if (options.onStateChange) {
        await options.onStateChange();
      }
    } catch {
      // State broadcasting must never break a browser tool call.
    }
  };

  const wrap = (
    name: BrowserToolName,
    description: string,
    paramsSchema: AgentTool["paramsSchema"],
  ): AgentTool => ({
    name,
    description,
    paramsSchema,
    buildAction(params) {
      return browserAction(name, params, options.credentials);
    },
    execute(params, context) {
      return executeBrowserTool(name, params, context, {
        sandbox,
        ...(options.credentials !== undefined
          ? { credentials: options.credentials }
          : {}),
        notifyState,
      });
    },
  });

  const definitions = new Map(
    BROWSER_TOOL_DEFINITIONS.map((definition) => [definition.name, definition]),
  );
  const descriptionFor = (name: BrowserToolName): string =>
    definitions.get(name)?.description ?? name;

  return BROWSER_TOOL_SCHEMAS.map(([name, schema]) =>
    wrap(name, descriptionFor(name), schema),
  );
}

export function supportsBrowserTools(sandbox: SandboxClientLike): boolean {
  return (
    typeof sandbox.browserNavigate === "function" &&
    typeof sandbox.browserRead === "function" &&
    typeof sandbox.browserClick === "function" &&
    typeof sandbox.browserFill === "function" &&
    typeof sandbox.browserScreenshot === "function"
  );
}
