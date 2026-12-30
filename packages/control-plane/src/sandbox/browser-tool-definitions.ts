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
  download: "browser_download",
  upload: "browser_upload",
} as const;

export type BrowserToolName =
  (typeof BROWSER_TOOL_NAMES)[keyof typeof BROWSER_TOOL_NAMES];

export const BROWSER_TOOL_NAMES_LIST = Object.values(BROWSER_TOOL_NAMES);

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
  {
    name: BROWSER_TOOL_NAMES.download,
    description:
      "Download a file from this Run's Sandbox Chromium tab into the Sandbox workspace by clicking a download element (ref or selector) or fetching from an http/https url. Saved under downloads/ by default or at a workspace-relative savePath.",
    parameters: {
      type: "object",
      properties: {
        ref: {
          type: "string",
          description: "Stable element handle from browser_snapshot to click for download",
        },
        selector: {
          type: "string",
          description: "CSS selector fallback for the download link or button",
        },
        url: {
          type: "string",
          description: "Direct http/https download URL",
        },
        savePath: {
          type: "string",
          description:
            "Optional workspace-relative destination path (default downloads/<suggestedFilename>)",
        },
        timeoutMs: {
          type: "number",
          description: "Optional download timeout in milliseconds (1000..60000)",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: BROWSER_TOOL_NAMES.upload,
    description:
      "Upload one or more files from the Sandbox workspace into a file input or file chooser trigger in this Run's Sandbox Chromium tab by stable ref from browser_snapshot (preferred) or CSS selector, returning uploaded paths and the updated page snapshot.",
    parameters: {
      type: "object",
      properties: {
        ref: {
          type: "string",
          description: "Stable element handle from browser_snapshot for the file input or upload button",
        },
        selector: {
          type: "string",
          description: "CSS selector fallback for the file input or upload button",
        },
        paths: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 10,
          description: "Workspace-relative paths of files to upload (1 to 10 files)",
        },
        timeoutMs: {
          type: "number",
          description: "Optional upload timeout in milliseconds (1000..60000)",
        },
      },
      required: ["paths"],
      additionalProperties: false,
    },
  },
];
