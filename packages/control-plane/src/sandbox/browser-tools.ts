import { z } from "zod";
import {
  browserRefSchema,
  normalizeBrowserRef,
  SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_SELECTOR_LENGTH,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_VALUE_LENGTH,
  type SandboxBrowserSnapshotResult,
} from "@muse/shared";
import type { AgentTool } from "../agent/tools.js";
import { ToolExecutionError } from "../agent/tools.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { WebsiteCredentialService } from "../credentials/service.js";
import type { LlmToolDefinition } from "../llm/gateway.js";
import type { SentinelAction } from "../sentinel/policy.js";
import { SandboxRpcError, type SandboxClientLike } from "./client.js";

export const BROWSER_TOOL_NAMES = {
  navigate: "browser_navigate",
  read: "browser_read",
  snapshot: "browser_snapshot",
  click: "browser_click",
  fill: "browser_fill",
  scroll: "browser_scroll",
  back: "browser_back",
  tabs: "browser_tabs",
  wait: "browser_wait",
  keyboard: "browser_keyboard",
  fillCredential: "browser_fill_credential",
  listCredentials: "browser_list_credentials",
  screenshot: "browser_screenshot",
} as const;

export type BrowserToolName =
  (typeof BROWSER_TOOL_NAMES)[keyof typeof BROWSER_TOOL_NAMES];

export const BROWSER_TOOL_NAMES_LIST = Object.values(BROWSER_TOOL_NAMES);

const timeoutSchema = z
  .number()
  .int()
  .positive()
  .max(SANDBOX_MAX_BROWSER_TIMEOUT_MS)
  .optional();

const navigateArgsSchema = z.object({
  url: z
    .string()
    .trim()
    .url("URL must be valid")
    .refine((value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    }, "URL must use http or https"),
  waitUntil: z.enum(["load", "domcontentloaded", "networkidle"]).optional(),
  timeoutMs: timeoutSchema,
});

const readArgsSchema = z.object({});

const snapshotArgsSchema = z.object({});

const clickArgsSchema = z
  .object({
    selector: z
      .string()
      .trim()
      .min(1, "selector is required")
      .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long")
      .optional(),
    ref: browserRefSchema.optional(),
    timeoutMs: timeoutSchema,
  })
  .refine((value) => Boolean(value.selector || value.ref), {
    message: "selector or ref is required",
    path: ["selector"],
  });

const fillArgsSchema = z
  .object({
    selector: z
      .string()
      .trim()
      .min(1, "selector is required")
      .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long")
      .optional(),
    ref: browserRefSchema.optional(),
    value: z
      .string()
      .max(SANDBOX_MAX_BROWSER_VALUE_LENGTH, "value is too long"),
    submit: z.boolean().optional(),
    timeoutMs: timeoutSchema,
  })
  .refine((value) => Boolean(value.selector || value.ref), {
    message: "selector or ref is required",
    path: ["selector"],
  });

const scrollArgsSchema = z.object({
  deltaX: z.number().finite().min(-50_000).max(50_000).optional(),
  deltaY: z.number().finite().min(-50_000).max(50_000).optional(),
  selector: z
    .string()
    .trim()
    .min(1)
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH)
    .optional(),
  timeoutMs: timeoutSchema,
});

const backArgsSchema = z.object({
  timeoutMs: timeoutSchema,
});

const tabsArgsSchema = z.object({
  action: z.enum(["list", "switch", "close"]).default("list"),
  targetRunId: z.string().trim().min(1).max(120).optional(),
});

const waitArgsSchema = z.object({
  ms: z.number().int().positive().max(60_000).optional(),
  selector: z
    .string()
    .trim()
    .min(1)
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH)
    .optional(),
  timeoutMs: timeoutSchema,
});

const keyboardArgsSchema = z.object({
  key: z.string().trim().min(1).max(64).optional(),
  text: z
    .string()
    .max(SANDBOX_MAX_BROWSER_VALUE_LENGTH, "text is too long")
    .optional(),
  selector: z
    .string()
    .trim()
    .min(1)
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH)
    .optional(),
  timeoutMs: timeoutSchema,
});

const fillCredentialArgsSchema = z.object({
  credentialId: z.string().trim().min(1, "credentialId is required").max(120),
  usernameSelector: z
    .string()
    .trim()
    .min(1, "usernameSelector is required")
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH),
  passwordSelector: z
    .string()
    .trim()
    .min(1, "passwordSelector is required")
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH),
  submit: z.boolean().optional(),
  timeoutMs: timeoutSchema,
});

const listCredentialsArgsSchema = z.object({});

const screenshotArgsSchema = z.object({
  path: z.string().trim().min(1).max(1_024).optional(),
});

export const BROWSER_TOOL_DEFINITIONS: LlmToolDefinition[] = [
  {
    name: BROWSER_TOOL_NAMES.navigate,
    description:
      "Navigate a Sandbox Chromium tab to an http/https URL through the Sentinel proxy. Each Run gets its own isolated tab.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Destination http or https URL" },
        waitUntil: {
          type: "string",
          enum: ["load", "domcontentloaded", "networkidle"],
          description: "Navigation wait condition (default domcontentloaded)",
        },
        timeoutMs: {
          type: "number",
          description: "Optional navigation timeout in milliseconds",
        },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.read,
    description:
      "Read the current URL, page title and visible text of this Run's Sandbox Chromium tab.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.snapshot,
    description:
      "Capture a structured Accessibility Tree snapshot of this Run's Sandbox Chromium tab. Returns snapshot text with stable [ref=eN] handles plus an elements array; prefer browser_snapshot with browser_click/browser_fill refs over CSS selectors. Password and sensitive input values are always [redacted].",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.click,
    description:
      "Click an element in this Run's Sandbox Chromium tab by stable ref from browser_snapshot (preferred) or a CSS selector, then return the updated page snapshot.",
    parameters: {
      type: "object",
      properties: {
        ref: {
          type: "string",
          description: "Stable element handle from browser_snapshot such as e12",
        },
        selector: {
          type: "string",
          description: "Legacy CSS selector fallback for the element to click",
        },
        timeoutMs: {
          type: "number",
          description: "Optional click timeout in milliseconds",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.fill,
    description:
      "Fill a form field or input in this Run's Sandbox Chromium tab by stable ref from browser_snapshot (preferred) or a CSS selector, optionally submitting it with Enter.",
    parameters: {
      type: "object",
      properties: {
        ref: {
          type: "string",
          description: "Stable element handle from browser_snapshot such as e12",
        },
        selector: {
          type: "string",
          description: "Legacy CSS selector fallback for the input to fill",
        },
        value: { type: "string", description: "Text value to enter" },
        submit: {
          type: "boolean",
          description: "Press Enter after filling to submit",
        },
        timeoutMs: {
          type: "number",
          description: "Optional timeout in milliseconds",
        },
      },
      required: ["value"],
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.scroll,
    description:
      "Scroll this Run's Sandbox browser tab by pixels or bring a selector into view, then return the updated page snapshot.",
    parameters: {
      type: "object",
      properties: {
        deltaX: { type: "number", description: "Horizontal scroll delta in pixels" },
        deltaY: { type: "number", description: "Vertical scroll delta in pixels" },
        selector: { type: "string", description: "Optional selector to scroll into view" },
        timeoutMs: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.back,
    description:
      "Navigate back in this Run's Sandbox browser tab history and return the updated snapshot.",
    parameters: {
      type: "object",
      properties: { timeoutMs: { type: "number" } },
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.tabs,
    description:
      "List, switch between, or close Sandbox browser tabs. Tabs are keyed by Run id.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "switch", "close"] },
        targetRunId: { type: "string", description: "Run id of the target tab" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.wait,
    description:
      "Wait for a duration or CSS selector in this Run's Sandbox browser tab, then return the updated snapshot.",
    parameters: {
      type: "object",
      properties: {
        ms: { type: "number", description: "Milliseconds to wait (max 60000)" },
        selector: { type: "string", description: "Optional selector to wait for" },
        timeoutMs: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.keyboard,
    description:
      "Type text or press a key in this Run's Sandbox browser tab (optionally focusing a selector first).",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "Playwright key name such as Enter or Tab" },
        text: { type: "string", description: "Text to type" },
        selector: { type: "string", description: "Optional selector to focus" },
        timeoutMs: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.listCredentials,
    description:
      "List saved website credentials (id, name, site host, username only — never passwords) available for browser_fill_credential.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.fillCredential,
    description:
      "Fill a login form using a saved website credential. Sentinel verifies the current page host matches the credential site and requires Sensitive Write approval. The password never enters model context or Sandbox files.",
    parameters: {
      type: "object",
      properties: {
        credentialId: { type: "string", description: "Credential id from browser_list_credentials" },
        usernameSelector: { type: "string", description: "CSS selector for the username/email input" },
        passwordSelector: { type: "string", description: "CSS selector for the password input" },
        submit: { type: "boolean", description: "Submit after filling" },
        timeoutMs: { type: "number" },
      },
      required: ["credentialId", "usernameSelector", "passwordSelector"],
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.screenshot,
    description:
      "Capture a PNG screenshot of this Run's current browser tab into the Sandbox workspace.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description:
            "Optional workspace-relative .png path (default screenshots/browser-<run>.png)",
        },
      },
      additionalProperties: false,
    },
  },
];

function describeError(error: unknown): string {
  if (error instanceof SandboxRpcError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    const code =
      "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : null;
    return code ? `${code}: ${error.message}` : error.message;
  }
  return String(error);
}

function flattenAccessibilityElements(
  nodes: NonNullable<SandboxBrowserSnapshotResult["accessibility"]>["nodes"],
): Array<Record<string, unknown>> {
  const elements: Array<Record<string, unknown>> = [];
  for (const node of nodes) {
    if (node.ref) {
      elements.push({
        ref: node.ref,
        role: node.role,
        name: node.name,
        ...(node.value !== null ? { value: node.value } : {}),
        ...(Object.keys(node.states).length > 0 ? { states: node.states } : {}),
      });
    }
    if (node.children.length > 0) {
      elements.push(...flattenAccessibilityElements(node.children));
    }
  }
  return elements;
}

function formatSnapshot(result: SandboxBrowserSnapshotResult): string {
  const accessibility = result.accessibility;
  return JSON.stringify(
    {
      runId: result.runId,
      url: result.url,
      title: result.title,
      status: result.status,
      text: result.text,
      ...(accessibility
        ? {
            snapshot: accessibility.text,
            elements: flattenAccessibilityElements(accessibility.nodes),
          }
        : {}),
    },
    null,
    2,
  );
}

function browserAction(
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

  const wrap = (
    name: BrowserToolName,
    description: string,
    paramsSchema: z.ZodType<Record<string, unknown>>,
  ): AgentTool => ({
    name,
    description,
    paramsSchema,
    buildAction(params) {
      return browserAction(name, params, options.credentials);
    },
    async execute(params, context) {
      switch (name) {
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
              timeoutMs:
                parsed.timeoutMs ?? SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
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
                ...(parsed.selector !== undefined ? { selector: parsed.selector } : {}),
                ...(parsed.timeoutMs !== undefined ? { timeoutMs: parsed.timeoutMs } : {}),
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
              ...(parsed.timeoutMs !== undefined ? { timeoutMs: parsed.timeoutMs } : {}),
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
                ...(parsed.selector !== undefined ? { selector: parsed.selector } : {}),
                ...(parsed.timeoutMs !== undefined ? { timeoutMs: parsed.timeoutMs } : {}),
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
                ...(parsed.selector !== undefined ? { selector: parsed.selector } : {}),
                ...(parsed.timeoutMs !== undefined ? { timeoutMs: parsed.timeoutMs } : {}),
              },
              { signal: context.signal },
            ),
          );
        }
        case BROWSER_TOOL_NAMES.listCredentials: {
          if (!options.credentials) {
            return JSON.stringify({ credentials: [] });
          }
          return JSON.stringify(
            { credentials: options.credentials.listSummaries() },
            null,
            2,
          );
        }
        case BROWSER_TOOL_NAMES.fillCredential: {
          const parsed = fillCredentialArgsSchema.parse(params);
          if (!options.credentials) {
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
          let credential: { summary: { name: string; host: string; username: string }; password: string };
          try {
            credential = options.credentials.getWebsiteCredentialWithPassword(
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
    },
  });

  const definitions = new Map(
    BROWSER_TOOL_DEFINITIONS.map((definition) => [definition.name, definition]),
  );
  const descriptionFor = (name: BrowserToolName): string =>
    definitions.get(name)?.description ?? name;

  return [
    wrap(
      BROWSER_TOOL_NAMES.navigate,
      descriptionFor(BROWSER_TOOL_NAMES.navigate),
      navigateArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.read,
      descriptionFor(BROWSER_TOOL_NAMES.read),
      readArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.snapshot,
      descriptionFor(BROWSER_TOOL_NAMES.snapshot),
      snapshotArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.click,
      descriptionFor(BROWSER_TOOL_NAMES.click),
      clickArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.fill,
      descriptionFor(BROWSER_TOOL_NAMES.fill),
      fillArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.scroll,
      descriptionFor(BROWSER_TOOL_NAMES.scroll),
      scrollArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.back,
      descriptionFor(BROWSER_TOOL_NAMES.back),
      backArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.tabs,
      descriptionFor(BROWSER_TOOL_NAMES.tabs),
      tabsArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.wait,
      descriptionFor(BROWSER_TOOL_NAMES.wait),
      waitArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.keyboard,
      descriptionFor(BROWSER_TOOL_NAMES.keyboard),
      keyboardArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.listCredentials,
      descriptionFor(BROWSER_TOOL_NAMES.listCredentials),
      listCredentialsArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.fillCredential,
      descriptionFor(BROWSER_TOOL_NAMES.fillCredential),
      fillCredentialArgsSchema,
    ),
    wrap(
      BROWSER_TOOL_NAMES.screenshot,
      descriptionFor(BROWSER_TOOL_NAMES.screenshot),
      screenshotArgsSchema,
    ),
  ];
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
