import { normalizeBrowserRef } from "@muse/shared";
import { ToolExecutionError } from "../agent/tools.js";
import {
  BROWSER_TOOL_NAMES,
  clickArgsSchema,
  fillArgsSchema,
  fillCredentialArgsSchema,
  keyboardArgsSchema,
  scrollArgsSchema,
  waitArgsSchema,
} from "./browser-tool-schemas.js";
import { describeError, formatSnapshot } from "./browser-snapshot-format.js";
import {
  executeBrowserSnapshot,
  type BrowserToolExecutionContext,
  type BrowserToolExecutionDeps,
} from "./browser-tool-actions.js";

export type BrowserInteractionToolName =
  | typeof BROWSER_TOOL_NAMES.click
  | typeof BROWSER_TOOL_NAMES.fill
  | typeof BROWSER_TOOL_NAMES.scroll
  | typeof BROWSER_TOOL_NAMES.wait
  | typeof BROWSER_TOOL_NAMES.keyboard
  | typeof BROWSER_TOOL_NAMES.listCredentials
  | typeof BROWSER_TOOL_NAMES.fillCredential;

const INTERACTION_TOOL_NAMES = new Set<string>([
  BROWSER_TOOL_NAMES.click,
  BROWSER_TOOL_NAMES.fill,
  BROWSER_TOOL_NAMES.scroll,
  BROWSER_TOOL_NAMES.wait,
  BROWSER_TOOL_NAMES.keyboard,
  BROWSER_TOOL_NAMES.listCredentials,
  BROWSER_TOOL_NAMES.fillCredential,
]);

export function isBrowserInteractionTool(
  toolName: string,
): toolName is BrowserInteractionToolName {
  return INTERACTION_TOOL_NAMES.has(toolName);
}

async function executeFillCredential(
  params: Record<string, unknown>,
  context: BrowserToolExecutionContext,
  deps: BrowserToolExecutionDeps,
): Promise<string> {
  const { sandbox, credentials, notifyState } = deps;
  const parsed = fillCredentialArgsSchema.parse(params);
  if (!credentials) {
    throw new ToolExecutionError(
      "CREDENTIAL_SERVICE_UNAVAILABLE: Website credential storage is not configured",
    );
  }
  if (
    typeof sandbox.browserFill !== "function" ||
    typeof sandbox.browserRead !== "function"
  ) {
    throw new ToolExecutionError(
      "BROWSER_UNAVAILABLE: Sandbox does not expose browser fill",
    );
  }
  let credential: {
    summary: { name: string; host: string; username: string };
    password: string;
  };
  try {
    credential = credentials.getWebsiteCredentialWithPassword(
      parsed.credentialId,
    );
  } catch {
    throw new ToolExecutionError(
      "CREDENTIAL_NOT_FOUND: Saved website credential was not found",
    );
  }
  let currentUrl = "";
  try {
    const current = await sandbox.browserRead!(context.runId, {
      signal: context.signal,
    });
    currentUrl = current.url;
  } catch (error) {
    throw new ToolExecutionError(describeError(error));
  }
  let currentHost = "";
  try {
    currentHost = new URL(currentUrl).hostname.toLowerCase();
  } catch {
    currentHost = "";
  }
  if (!currentHost || currentHost !== credential.summary.host.toLowerCase()) {
    throw new ToolExecutionError(
      `CREDENTIAL_HOST_MISMATCH: Current page host "${currentHost || currentUrl}" does not match credential host "${credential.summary.host}"`,
    );
  }
  try {
    await sandbox.browserFill!(
      context.runId,
      {
        selector: parsed.usernameSelector,
        value: credential.summary.username,
        timeoutMs: parsed.timeoutMs,
      },
      { signal: context.signal },
    );
    const result = await sandbox.browserFill!(
      context.runId,
      {
        selector: parsed.passwordSelector,
        value: credential.password,
        submit: parsed.submit,
        timeoutMs: parsed.timeoutMs,
      },
      { signal: context.signal },
    );
    await notifyState();
    return formatSnapshot(result);
  } catch (error) {
    const raw = describeError(error);
    const safe = credential.password
      ? raw.split(credential.password).join("[redacted]")
      : raw;
    throw new ToolExecutionError(safe);
  }
}

export async function executeBrowserInteraction(
  toolName: BrowserInteractionToolName,
  params: Record<string, unknown>,
  context: BrowserToolExecutionContext,
  deps: BrowserToolExecutionDeps,
): Promise<string> {
  const { sandbox, credentials, notifyState } = deps;
  switch (toolName) {
    case BROWSER_TOOL_NAMES.click: {
      const parsed = clickArgsSchema.parse(params);
      if (typeof sandbox.browserClick !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return executeBrowserSnapshot(
        () =>
          sandbox.browserClick!(
            context.runId,
            {
              ...(parsed.selector !== undefined
                ? { selector: parsed.selector }
                : {}),
              ...(parsed.ref !== undefined
                ? { ref: normalizeBrowserRef(parsed.ref) }
                : {}),
            },
            {
              timeoutMs: parsed.timeoutMs,
              signal: context.signal,
            },
          ),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.fill: {
      const parsed = fillArgsSchema.parse(params);
      if (typeof sandbox.browserFill !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return executeBrowserSnapshot(
        () =>
          sandbox.browserFill!(
            context.runId,
            {
              ...(parsed.selector !== undefined
                ? { selector: parsed.selector }
                : {}),
              ...(parsed.ref !== undefined
                ? { ref: normalizeBrowserRef(parsed.ref) }
                : {}),
              value: parsed.value,
              submit: parsed.submit,
              timeoutMs: parsed.timeoutMs,
            },
            { signal: context.signal },
          ),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.scroll: {
      const parsed = scrollArgsSchema.parse(params);
      if (typeof sandbox.browserScroll !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser scroll",
        );
      }
      return executeBrowserSnapshot(
        () =>
          sandbox.browserScroll!(
            context.runId,
            {
              ...(parsed.deltaX !== undefined ? { deltaX: parsed.deltaX } : {}),
              ...(parsed.deltaY !== undefined ? { deltaY: parsed.deltaY } : {}),
              ...(parsed.selector !== undefined
                ? { selector: parsed.selector }
                : {}),
              ...(parsed.timeoutMs !== undefined
                ? { timeoutMs: parsed.timeoutMs }
                : {}),
            },
            { signal: context.signal },
          ),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.wait: {
      const parsed = waitArgsSchema.parse(params);
      if (typeof sandbox.browserWait !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser wait",
        );
      }
      return executeBrowserSnapshot(
        () =>
          sandbox.browserWait!(
            context.runId,
            {
              ...(parsed.ms !== undefined ? { ms: parsed.ms } : {}),
              ...(parsed.selector !== undefined
                ? { selector: parsed.selector }
                : {}),
              ...(parsed.timeoutMs !== undefined
                ? { timeoutMs: parsed.timeoutMs }
                : {}),
            },
            { signal: context.signal },
          ),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.keyboard: {
      const parsed = keyboardArgsSchema.parse(params);
      if (typeof sandbox.browserKeyboard !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser keyboard",
        );
      }
      return executeBrowserSnapshot(
        () =>
          sandbox.browserKeyboard!(
            context.runId,
            {
              ...(parsed.key !== undefined ? { key: parsed.key } : {}),
              ...(parsed.text !== undefined ? { text: parsed.text } : {}),
              ...(parsed.selector !== undefined
                ? { selector: parsed.selector }
                : {}),
              ...(parsed.timeoutMs !== undefined
                ? { timeoutMs: parsed.timeoutMs }
                : {}),
            },
            { signal: context.signal },
          ),
        notifyState,
      );
    }
    case BROWSER_TOOL_NAMES.listCredentials: {
      if (!credentials) {
        return JSON.stringify({ credentials: [] });
      }
      return JSON.stringify(
        { credentials: credentials.listSummaries() },
        null,
        2,
      );
    }
    case BROWSER_TOOL_NAMES.fillCredential:
      return executeFillCredential(params, context, deps);
  }
}
