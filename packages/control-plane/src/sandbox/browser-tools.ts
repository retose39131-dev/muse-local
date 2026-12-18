import { z } from "zod";
import {
  SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_SELECTOR_LENGTH,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_VALUE_LENGTH,
  type SandboxBrowserSnapshotResult,
} from "@muse/shared";
import type { AgentTool } from "../agent/tools.js";
import { ToolExecutionError } from "../agent/tools.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { LlmToolDefinition } from "../llm/gateway.js";
import type { SentinelAction } from "../sentinel/policy.js";
import { SandboxRpcError, type SandboxClientLike } from "./client.js";

export const BROWSER_TOOL_NAMES = {
  navigate: "browser_navigate",
  read: "browser_read",
  click: "browser_click",
  fill: "browser_fill",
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

const clickArgsSchema = z.object({
  selector: z
    .string()
    .trim()
    .min(1, "selector is required")
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long"),
  timeoutMs: timeoutSchema,
});

const fillArgsSchema = z.object({
  selector: z
    .string()
    .trim()
    .min(1, "selector is required")
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long"),
  value: z
    .string()
    .max(SANDBOX_MAX_BROWSER_VALUE_LENGTH, "value is too long"),
  submit: z.boolean().optional(),
  timeoutMs: timeoutSchema,
});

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
    name: BROWSER_TOOL_NAMES.click,
    description:
      "Click an element in this Run's Sandbox Chromium tab by CSS selector and return the updated page snapshot.",
    parameters: {
      type: "object",
      properties: {
        selector: {
          type: "string",
          description: "CSS selector for the element to click",
        },
        timeoutMs: {
          type: "number",
          description: "Optional click timeout in milliseconds",
        },
      },
      required: ["selector"],
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.fill,
    description:
      "Fill a form field or input in this Run's Sandbox Chromium tab, optionally submitting it with Enter.",
    parameters: {
      type: "object",
      properties: {
        selector: {
          type: "string",
          description: "CSS selector for the input to fill",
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
      required: ["selector", "value"],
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

function formatSnapshot(result: SandboxBrowserSnapshotResult): string {
  return JSON.stringify(
    {
      runId: result.runId,
      url: result.url,
      title: result.title,
      status: result.status,
      text: result.text,
    },
    null,
    2,
  );
}

function browserAction(
  toolName: BrowserToolName,
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "browser",
    method: toolName,
    path: typeof params.url === "string" ? params.url : null,
    params,
    access:
      toolName === BROWSER_TOOL_NAMES.read ||
      toolName === BROWSER_TOOL_NAMES.screenshot
        ? "read"
        : "write",
  };
}

export interface CreateBrowserToolsOptions {
  browserSession?: BrowserSessionService;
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
      return browserAction(name, params);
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
        case BROWSER_TOOL_NAMES.click: {
          const parsed = clickArgsSchema.parse(params);
          if (typeof sandbox.browserClick !== "function") {
            throw new ToolExecutionError(
              "BROWSER_UNAVAILABLE: Sandbox does not expose browser control",
            );
          }
          return runSnapshot(() =>
            sandbox.browserClick!(context.runId, parsed.selector, {
              timeoutMs: parsed.timeoutMs,
              signal: context.signal,
            }),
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
                selector: parsed.selector,
                value: parsed.value,
                submit: parsed.submit,
                timeoutMs: parsed.timeoutMs,
              },
              { signal: context.signal },
            ),
          );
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
