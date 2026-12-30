import { z } from "zod";
import {
  SANDBOX_BROWSER_A11Y_STATE_KEYS,
  SANDBOX_MAX_BROWSER_TIMEOUT_MS,
  type SandboxBrowserA11yNode,
  type SandboxBrowserSnapshotResult,
} from "./sandbox-browser-types.js";
import {
  browserRefSchema,
  browserRunIdSchema,
  browserSelectorSchema,
  browserUrlSchema,
} from "./sandbox-rpc-browser-schemas.js";

export const SANDBOX_MAX_BROWSER_DOWNLOAD_BYTES = 25 * 1024 * 1024;
export const SANDBOX_MIN_BROWSER_TRANSFER_TIMEOUT_MS = 1_000;
export const SANDBOX_MAX_BROWSER_UPLOAD_PATHS = 10;

const browserTransferTimeoutSchema = z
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

const browserTransferPathSchema = z
  .string()
  .trim()
  .min(1, "Workspace path must not be empty")
  .max(1_024, "Workspace path is too long");

export const sandboxBrowserDownloadRequestSchema = z
  .object({
    method: z.literal("browser.download"),
    runId: browserRunIdSchema.optional(),
    ref: browserRefSchema.optional(),
    selector: browserSelectorSchema.optional(),
    url: browserUrlSchema.optional(),
    savePath: browserTransferPathSchema.optional(),
    timeoutMs: browserTransferTimeoutSchema,
  })
  .refine((value) => Boolean(value.ref || value.selector || value.url), {
    message: "At least one of ref, selector, or url is required",
  })
  .refine((value) => !(value.url && (value.ref || value.selector)), {
    message: "Provide either url or ref/selector, not both",
  });

export type SandboxBrowserDownloadRequest = z.infer<
  typeof sandboxBrowserDownloadRequestSchema
>;

export const sandboxBrowserDownloadResultSchema = z.object({
  workspacePath: z.string().min(1),
  suggestedFilename: z.string().min(1),
  url: z.string(),
  size: z.number().int().nonnegative(),
  mimeType: z.string(),
  pageUrl: z.string(),
  title: z.string(),
});

export type SandboxBrowserDownloadResult = z.infer<
  typeof sandboxBrowserDownloadResultSchema
>;

export const sandboxBrowserUploadRequestSchema = z
  .object({
    method: z.literal("browser.upload"),
    runId: browserRunIdSchema.optional(),
    ref: browserRefSchema.optional(),
    selector: browserSelectorSchema.optional(),
    paths: z
      .array(browserTransferPathSchema)
      .min(1, "At least one file path is required")
      .max(
        SANDBOX_MAX_BROWSER_UPLOAD_PATHS,
        `At most ${SANDBOX_MAX_BROWSER_UPLOAD_PATHS} files can be uploaded at once`,
      ),
    timeoutMs: browserTransferTimeoutSchema,
  })
  .refine((value) => Boolean(value.ref || value.selector), {
    message: "Either ref or selector is required",
  });

export type SandboxBrowserUploadRequest = z.infer<
  typeof sandboxBrowserUploadRequestSchema
>;

const a11yStateValueSchema = z.union([z.boolean(), z.number()]);

const a11yStateRecordSchema = z.record(
  z.enum(SANDBOX_BROWSER_A11Y_STATE_KEYS),
  a11yStateValueSchema,
);

const sandboxBrowserA11yNodeSchema: z.ZodType<SandboxBrowserA11yNode> = z.lazy(
  () =>
    z.object({
      role: z.string(),
      name: z.string().nullable(),
      value: z.string().nullable(),
      ref: z.string().nullable(),
      states: a11yStateRecordSchema,
      children: z.array(sandboxBrowserA11yNodeSchema),
    }),
);

const sandboxBrowserSnapshotResultSchema: z.ZodType<SandboxBrowserSnapshotResult> =
  z.object({
    runId: z.string(),
    url: z.string(),
    title: z.string(),
    text: z.string(),
    status: z.number().int().nullable(),
    accessibility: z
      .object({
        nodes: z.array(sandboxBrowserA11yNodeSchema),
        text: z.string(),
      })
      .optional(),
  });

export const sandboxBrowserUploadResultSchema = z.object({
  uploadedFiles: z.array(z.string().min(1)),
  snapshot: sandboxBrowserSnapshotResultSchema,
});

export type SandboxBrowserUploadResult = z.infer<
  typeof sandboxBrowserUploadResultSchema
>;
