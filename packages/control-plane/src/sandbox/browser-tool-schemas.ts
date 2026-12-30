import { z } from "zod";
import {
  browserRefSchema,
  SANDBOX_MAX_BROWSER_SELECTOR_LENGTH,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_VALUE_LENGTH,
} from "@muse/shared";
import {
  BROWSER_TOOL_NAMES,
  type BrowserToolName,
} from "./browser-tool-definitions.js";
import {
  downloadArgsSchema,
  httpUrlSchema,
  uploadArgsSchema,
} from "./browser-transfer-schemas.js";

export {
  BROWSER_TOOL_DEFINITIONS,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_NAMES_LIST,
  type BrowserToolName,
} from "./browser-tool-definitions.js";
export {
  downloadArgsSchema,
  uploadArgsSchema,
} from "./browser-transfer-schemas.js";

const timeoutSchema = z
  .number()
  .int()
  .positive()
  .max(SANDBOX_MAX_BROWSER_TIMEOUT_MS)
  .optional();

const selectorSchema = z
  .string()
  .trim()
  .min(1, "selector is required")
  .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long");

export const navigateArgsSchema = z.object({
  url: httpUrlSchema,
  waitUntil: z.enum(["load", "domcontentloaded", "networkidle"]).optional(),
  timeoutMs: timeoutSchema,
});

export const readArgsSchema = z.object({});

export const snapshotArgsSchema = z.object({});

export const clickArgsSchema = z
  .object({
    selector: selectorSchema.optional(),
    ref: browserRefSchema.optional(),
    timeoutMs: timeoutSchema,
  })
  .refine((value) => Boolean(value.selector || value.ref), {
    message: "selector or ref is required",
    path: ["selector"],
  });

export const fillArgsSchema = z
  .object({
    selector: selectorSchema.optional(),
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
  selector: selectorSchema.optional(),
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
  selector: selectorSchema.optional(),
  timeoutMs: timeoutSchema,
});

export const keyboardArgsSchema = z.object({
  key: z.string().trim().min(1).max(64).optional(),
  text: z
    .string()
    .max(SANDBOX_MAX_BROWSER_VALUE_LENGTH, "text is too long")
    .optional(),
  selector: selectorSchema.optional(),
  timeoutMs: timeoutSchema,
});

export const fillCredentialArgsSchema = z.object({
  credentialId: z.string().trim().min(1, "credentialId is required").max(120),
  usernameSelector: selectorSchema,
  passwordSelector: selectorSchema,
  submit: z.boolean().optional(),
  timeoutMs: timeoutSchema,
});

export const listCredentialsArgsSchema = z.object({});

export const screenshotArgsSchema = z.object({
  path: z.string().trim().min(1).max(1_024).optional(),
});

export const BROWSER_TOOL_SCHEMAS: ReadonlyArray<
  readonly [BrowserToolName, z.ZodType<Record<string, unknown>>]
> = [
  [BROWSER_TOOL_NAMES.navigate, navigateArgsSchema],
  [BROWSER_TOOL_NAMES.read, readArgsSchema],
  [BROWSER_TOOL_NAMES.snapshot, snapshotArgsSchema],
  [BROWSER_TOOL_NAMES.click, clickArgsSchema],
  [BROWSER_TOOL_NAMES.fill, fillArgsSchema],
  [BROWSER_TOOL_NAMES.scroll, scrollArgsSchema],
  [BROWSER_TOOL_NAMES.back, backArgsSchema],
  [BROWSER_TOOL_NAMES.tabs, tabsArgsSchema],
  [BROWSER_TOOL_NAMES.wait, waitArgsSchema],
  [BROWSER_TOOL_NAMES.keyboard, keyboardArgsSchema],
  [BROWSER_TOOL_NAMES.listCredentials, listCredentialsArgsSchema],
  [BROWSER_TOOL_NAMES.fillCredential, fillCredentialArgsSchema],
  [BROWSER_TOOL_NAMES.screenshot, screenshotArgsSchema],
  [BROWSER_TOOL_NAMES.download, downloadArgsSchema],
  [BROWSER_TOOL_NAMES.upload, uploadArgsSchema],
];
