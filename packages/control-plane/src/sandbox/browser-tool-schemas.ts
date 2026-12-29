import { z } from "zod";
import {
  browserRefSchema,
  SANDBOX_MAX_BROWSER_SELECTOR_LENGTH,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_VALUE_LENGTH,
} from "@muse/shared";
export {
  BROWSER_TOOL_DEFINITIONS,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_NAMES_LIST,
  type BrowserToolName,
} from "./browser-tool-definitions.js";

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
