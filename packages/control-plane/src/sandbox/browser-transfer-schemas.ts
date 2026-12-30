import { z } from "zod";
import {
  browserRefSchema,
  SANDBOX_MAX_BROWSER_SELECTOR_LENGTH,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  SANDBOX_MAX_BROWSER_UPLOAD_PATHS,
  SANDBOX_MIN_BROWSER_TRANSFER_TIMEOUT_MS,
} from "@muse/shared";

const transferTimeoutSchema = z
  .number()
  .int()
  .min(
    SANDBOX_MIN_BROWSER_TRANSFER_TIMEOUT_MS,
    `timeoutMs must be at least ${SANDBOX_MIN_BROWSER_TRANSFER_TIMEOUT_MS}`,
  )
  .max(
    SANDBOX_MAX_BROWSER_TIMEOUT_MS,
    `timeoutMs must be at most ${SANDBOX_MAX_BROWSER_TIMEOUT_MS}`,
  )
  .optional();

const transferSelectorSchema = z
  .string()
  .trim()
  .min(1, "selector is required")
  .max(SANDBOX_MAX_BROWSER_SELECTOR_LENGTH, "selector is too long");

const transferPathSchema = z
  .string()
  .trim()
  .min(1, "Workspace path must not be empty")
  .max(1_024, "Workspace path is too long");

export const httpUrlSchema = z
  .string()
  .trim()
  .max(2_048, "URL is too long")
  .url("URL must be valid")
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "URL must use http or https");

export const downloadArgsSchema = z
  .object({
    ref: browserRefSchema.optional(),
    selector: transferSelectorSchema.optional(),
    url: httpUrlSchema.optional(),
    savePath: transferPathSchema.optional(),
    timeoutMs: transferTimeoutSchema,
  })
  .refine((value) => Boolean(value.ref || value.selector || value.url), {
    message: "At least one of ref, selector, or url is required",
  })
  .refine((value) => !(value.url && (value.ref || value.selector)), {
    message: "Provide either url or ref/selector, not both",
  });

export const uploadArgsSchema = z
  .object({
    ref: browserRefSchema.optional(),
    selector: transferSelectorSchema.optional(),
    paths: z
      .array(transferPathSchema)
      .min(1, "At least one file path is required")
      .max(
        SANDBOX_MAX_BROWSER_UPLOAD_PATHS,
        `At most ${SANDBOX_MAX_BROWSER_UPLOAD_PATHS} files can be uploaded at once`,
      ),
    timeoutMs: transferTimeoutSchema,
  })
  .refine((value) => Boolean(value.ref || value.selector), {
    message: "selector or ref is required",
    path: ["selector"],
  });
