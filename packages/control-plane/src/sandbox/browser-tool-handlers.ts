import {
  normalizeBrowserRef,
  SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
  type SandboxBrowserSnapshotResult,
} from "@muse/shared";
import { ToolExecutionError, type AgentToolContext } from "../agent/tools.js";
import type { WebsiteCredentialService } from "../credentials/service.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SandboxClientLike } from "./client.js";
import {
  backArgsSchema,
  BROWSER_TOOL_NAMES,
  clickArgsSchema,
  fillArgsSchema,
  fillCredentialArgsSchema,
  keyboardArgsSchema,
  navigateArgsSchema,
  scrollArgsSchema,
  screenshotArgsSchema,
  snapshotArgsSchema,
  tabsArgsSchema,
  waitArgsSchema,
  type BrowserToolName,
} from "./browser-tool-schemas.js";
import { describeError, formatSnapshot } from "./browser-snapshot-format.js";

export interface BrowserToolExecutionDeps {
  sandbox: SandboxClientLike;
  credentials?: WebsiteCredentialService;
  notifyState: () => Promise<void>;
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
    path: typeof params.url === "string" ? params.url : null,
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

export async function executeBrowserTool(
  toolName: BrowserToolName,
  params: Record<string, unknown>,
  context: Pick<AgentToolContext, "runId" | "signal">,
  deps: BrowserToolExecutionDeps,
): Promise<string> {
  const { sandbox, credentials, notifyState } = deps;
  const runSnapshot = async (
    operation: () => Promise<SandboxBrowserSnapshotResult>,
  ): Promise<string> => {
    try {
      const result = await operation();
      await notifyState();
      return formatSnapshot(result);
    } catch (error) {
      throw new ToolExecutionError(describeError(error));
    }
  };

  switch (toolName) {
    case BROWSER_TOOL_NAMES.navigate: {
      const parsed = navigateArgsSchema.parse(params);
      if (typeof sandbox.browserNavigate !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return runSnapshot(() =>
        sandbox.browserNavigate!(context.runId, parsed.url, {
          waitUntil: parsed.waitUntil,
          timeoutMs: parsed.timeoutMs ?? SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
          signal: context.signal,
        }),
      );
    }
    case BROWSER_TOOL_NAMES.read: {
      if (typeof sandbox.browserRead !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return runSnapshot(() =>
        sandbox.browserRead!(context.runId, { signal: context.signal }),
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
      return runSnapshot(snapshotOperation);
    }
    case BROWSER_TOOL_NAMES.click: {
      const parsed = clickArgsSchema.parse(params);
      if (typeof sandbox.browserClick !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return runSnapshot(() =>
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
      );
    }
    case BROWSER_TOOL_NAMES.fill: {
      const parsed = fillArgsSchema.parse(params);
      if (typeof sandbox.browserFill !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
        );
      }
      return runSnapshot(() =>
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
      );
    }
    case BROWSER_TOOL_NAMES.scroll: {
      const parsed = scrollArgsSchema.parse(params);
      if (typeof sandbox.browserScroll !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser scroll",
        );
      }
      return runSnapshot(() =>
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
      );
    }
    case BROWSER_TOOL_NAMES.back: {
      const parsed = backArgsSchema.parse(params);
      if (typeof sandbox.browserBack !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser back",
        );
      }
      return runSnapshot(() =>
        sandbox.browserBack!(context.runId, {
          ...(parsed.timeoutMs !== undefined
            ? { timeoutMs: parsed.timeoutMs }
            : {}),
          signal: context.signal,
        }),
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
    case BROWSER_TOOL_NAMES.wait: {
      const parsed = waitArgsSchema.parse(params);
      if (typeof sandbox.browserWait !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser wait",
        );
      }
      return runSnapshot(() =>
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
      );
    }
    case BROWSER_TOOL_NAMES.keyboard: {
      const parsed = keyboardArgsSchema.parse(params);
      if (typeof sandbox.browserKeyboard !== "function") {
        throw new ToolExecutionError(
          "BROWSER_UNAVAILABLE: Sandbox does not expose browser keyboard",
        );
      }
      return runSnapshot(() =>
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
    case BROWSER_TOOL_NAMES.fillCredential: {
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
        const safe = raw.split(credential.password).join("[redacted]");
        throw new ToolExecutionError(safe);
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
