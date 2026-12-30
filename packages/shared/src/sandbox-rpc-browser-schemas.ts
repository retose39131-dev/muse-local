import { z } from "zod";
import {
  SANDBOX_BROWSER_REF_PATTERN,
  SANDBOX_MAX_BROWSER_SELECTOR_LENGTH,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_VALUE_LENGTH,
} from "./sandbox-browser-types.js";

export const browserRunIdSchema = z
  .string()
  .trim()
  .min(1, "runId is required")
  .max(120, "runId is too long");

export const browserUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(2_048, "URL is too long")
  .refine(
    (value) => /^https?:\/\/\S+$/i.test(value),
    "URL must use http or https",
  );

const browserTimeoutSchema = z
  .number()
  .int()
  .positive()
  .max(SANDBOX_MAX_BROWSER_TIMEOUT_MS)
  .optional();

export const browserSelectorSchema = z
  .string()
  .trim()
  .min(1, "selector is required")
  .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long");

export const browserRefSchema = z
  .string()
  .trim()
  .min(2, "ref is required")
  .max(32, "ref is too long")
  .regex(SANDBOX_BROWSER_REF_PATTERN, "ref must look like e12 or [ref=e12]");

export const sandboxBrowserNavigateRequestSchema = z.object({
  method: z.literal("browser.navigate"),
  runId: browserRunIdSchema,
  url: browserUrlSchema,
  waitUntil: z.enum(["load", "domcontentloaded", "networkidle"]).optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserReadRequestSchema = z.object({
  method: z.literal("browser.read"),
  runId: browserRunIdSchema,
});

export const sandboxBrowserSnapshotRequestSchema = z.object({
  method: z.literal("browser.snapshot"),
  runId: browserRunIdSchema,
});

export const sandboxBrowserClickRequestSchema = z.object({
  method: z.literal("browser.click"),
  runId: browserRunIdSchema,
  selector: browserSelectorSchema.optional(),
  ref: browserRefSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserFillRequestSchema = z.object({
  method: z.literal("browser.fill"),
  runId: browserRunIdSchema,
  selector: browserSelectorSchema.optional(),
  ref: browserRefSchema.optional(),
  value: z
    .string()
    .max(SANDBOX_MAX_BROWSER_VALUE_LENGTH, "value is too long"),
  submit: z.boolean().optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserScrollRequestSchema = z.object({
  method: z.literal("browser.scroll"),
  runId: browserRunIdSchema,
  deltaX: z.number().finite().min(-50_000).max(50_000).optional(),
  deltaY: z.number().finite().min(-50_000).max(50_000).optional(),
  selector: browserSelectorSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserBackRequestSchema = z.object({
  method: z.literal("browser.back"),
  runId: browserRunIdSchema,
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserTabsRequestSchema = z.object({
  method: z.literal("browser.tabs"),
  runId: browserRunIdSchema,
  action: z.enum(["list", "switch", "close"]),
  targetRunId: browserRunIdSchema.optional(),
});

export const sandboxBrowserWaitRequestSchema = z.object({
  method: z.literal("browser.wait"),
  runId: browserRunIdSchema,
  ms: z.number().int().positive().max(60_000).optional(),
  selector: browserSelectorSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserKeyboardRequestSchema = z.object({
  method: z.literal("browser.keyboard"),
  runId: browserRunIdSchema,
  key: z.string().trim().min(1).max(64).optional(),
  text: z.string().max(SANDBOX_MAX_BROWSER_VALUE_LENGTH).optional(),
  selector: browserSelectorSchema.optional(),
  timeoutMs: browserTimeoutSchema,
});

export const sandboxBrowserThumbnailRequestSchema = z.object({
  method: z.literal("browser.thumbnail"),
  runId: browserRunIdSchema.optional(),
});

export const sandboxBrowserClearCookiesRequestSchema = z.object({
  method: z.literal("browser.clearCookies"),
});

export const sandboxBrowserScreenshotRequestSchema = z.object({
  method: z.literal("browser.screenshot"),
  runId: browserRunIdSchema,
  path: z.string().trim().min(1).max(1_024).optional(),
});

export const sandboxBrowserStateRequestSchema = z.object({
  method: z.literal("browser.state"),
});

export const sandboxBrowserCloseTabRequestSchema = z.object({
  method: z.literal("browser.closeTab"),
  runId: browserRunIdSchema,
});

export const sandboxBrowserTakeoverLockRequestSchema = z.object({
  method: z.literal("browser.takeover.lock"),
});

export const sandboxBrowserTakeoverReleaseRequestSchema = z.object({
  method: z.literal("browser.takeover.release"),
});

export const SANDBOX_BROWSER_CORE_RPC_METHODS = [
  "browser.navigate",
  "browser.read",
  "browser.snapshot",
  "browser.click",
  "browser.fill",
  "browser.scroll",
  "browser.back",
  "browser.tabs",
  "browser.wait",
  "browser.keyboard",
  "browser.screenshot",
  "browser.thumbnail",
  "browser.clearCookies",
  "browser.state",
  "browser.closeTab",
  "browser.takeover.lock",
  "browser.takeover.release",
] as const;

export const SANDBOX_BROWSER_CORE_RPC_REQUEST_SCHEMAS = [
  sandboxBrowserNavigateRequestSchema,
  sandboxBrowserReadRequestSchema,
  sandboxBrowserSnapshotRequestSchema,
  sandboxBrowserClickRequestSchema,
  sandboxBrowserFillRequestSchema,
  sandboxBrowserScrollRequestSchema,
  sandboxBrowserBackRequestSchema,
  sandboxBrowserTabsRequestSchema,
  sandboxBrowserWaitRequestSchema,
  sandboxBrowserKeyboardRequestSchema,
  sandboxBrowserThumbnailRequestSchema,
  sandboxBrowserClearCookiesRequestSchema,
  sandboxBrowserScreenshotRequestSchema,
  sandboxBrowserStateRequestSchema,
  sandboxBrowserCloseTabRequestSchema,
  sandboxBrowserTakeoverLockRequestSchema,
  sandboxBrowserTakeoverReleaseRequestSchema,
] as const;
