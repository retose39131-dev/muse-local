import { z } from "zod";
import {
  browserRefSchema,
  SANDBOX_MAX_BROWSER_SELECTOR_LENGTH,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_VALUE_LENGTH,
} from "@muse/shared";
import type { LlmToolDefinition } from "../llm/gateway.js";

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

export const navigateArgsSchema = z.object({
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

export const readArgsSchema = z.object({});

export const snapshotArgsSchema = z.object({});

export const clickArgsSchema = z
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

export const fillArgsSchema = z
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

export const scrollArgsSchema = z.object({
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

export const backArgsSchema = z.object({
  timeoutMs: timeoutSchema,
});

export const tabsArgsSchema = z.object({
  action: z.enum(["list", "switch", "close"]).default("list"),
  targetRunId: z.string().trim().min(1).max(120).optional(),
});

export const waitArgsSchema = z.object({
  ms: z.number().int().positive().max(60_000).optional(),
  selector: z
    .string()
    .trim()
    .min(1)
    .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH)
    .optional(),
  timeoutMs: timeoutSchema,
});

export const keyboardArgsSchema = z.object({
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

export const fillCredentialArgsSchema = z.object({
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

export const listCredentialsArgsSchema = z.object({});

export const screenshotArgsSchema = z.object({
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
