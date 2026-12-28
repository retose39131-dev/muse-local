import { SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS } from "@muse/shared";
import { ToolExecutionError } from "../agent/tools.js";
import {
  backArgsSchema,
  BROWSER_TOOL_NAMES,
  navigateArgsSchema,
  screenshotArgsSchema,
  snapshotArgsSchema,
  tabsArgsSchema,
  type BrowserToolName,
} from "./browser-tool-schemas.js";
import { describeError } from "./browser-snapshot-format.js";
import {
  executeBrowserSnapshot,
  type BrowserToolExecutionContext,
  type BrowserToolExecutionDeps,
} from "./browser-tool-actions.js";
import {
  executeBrowserInteraction,
  isBrowserInteractionTool,
} from "./browser-interaction-handlers.js";

export { browserAction } from "./browser-tool-actions.js";
export type { BrowserToolExecutionDeps } from "./browser-tool-actions.js";

export async function executeBrowserTool(
  toolName: BrowserToolName,
  params: Record<string, unknown>,
  context: BrowserToolExecutionContext,
  deps: BrowserToolExecutionDeps,
): Promise<string> {
  if (isBrowserInteractionTool(toolName)) {
    return executeBrowserInteraction(toolName, params, context, deps);
  }
  const { sandbox, notifyState } = deps;
  switch (toolName) {
    case BROWSER_TOOL_NAMES.navigate: {
      const parsed = navigateArgsSchema.parse(params);
      if (typeof sandbox.browserNavigate !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return executeBrowserSnapshot(
        () =>
          sandbox.browserNavigate!(context.runId, parsed.url, {
            waitUntil: parsed.waitUntil,
            timeoutMs: parsed.timeoutMs ?? SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
            signal: context.signal,
          }),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.read: {
      if (typeof sandbox.browserRead !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return executeBrowserSnapshot(
        () => sandbox.browserRead!(context.runId, { signal: context.signal }),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.snapshot: {
      snapshotArgsSchema.parse(params);
      const snapshotOperation =
        typeof sandbox.browserSnapshot === "function"
          ? () =>
              sandbox.browserSnapshot!(context.runId, {
                signal: context.signal,
              })
          : typeof sandbox.browserRead === "function"
            ? () =>
                sandbox.browserRead!(context.runId, {
                  signal: context.signal,
                })
            : null;
      if (!snapshotOperation) {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return executeBrowserSnapshot(snapshotOperation, notifyState);
    }
    case BROWSER_TOOL_NAMES.back: {
      const parsed = backArgsSchema.parse(params);
      if (typeof sandbox.browserBack !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser back",
        );
      }
      return executeBrowserSnapshot(
        () =>
          sandbox.browserBack!(context.runId, {
            ...(parsed.timeoutMs !== undefined
              ? { timeoutMs: parsed.timeoutMs }
              : {}),
            signal: context.signal,
          }),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.tabs: {
      const parsed = tabsArgsSchema.parse(params);
      if (typeof sandbox.browserTabs !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser tabs",
        );
      }
      try {
        const result = await sandbox.browserTabs!(
          context.runId,
          {
            action: parsed.action,
            ...(parsed.targetRunId !== undefined
              ? { targetRunId: parsed.targetRunId }
              : {}),
          },
          { signal: context.signal },
        );
        await notifyState();
        return JSON.stringify(result, null, 2);
      } catch (error) {
        throw new ToolExecutionError(describeError(error));
      }
    }
    case BROWSER_TOOL_NAMES.screenshot: {
      const parsed = screenshotArgsSchema.parse(params);
      if (typeof sandbox.browserScreenshot !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      try {
        const result = await sandbox.browserScreenshot!(context.runId, {
          path: parsed.path,
          signal: context.signal,
        });
        await notifyState();
        return JSON.stringify(result, null, 2);
      } catch (error) {
        throw new ToolExecutionError(describeError(error));
      }
    }
  }
  throw new ToolExecutionError(
    `BROWSER_UNAVAILABLE: Unknown browser tool ${String(toolName)}`,
  );
}
