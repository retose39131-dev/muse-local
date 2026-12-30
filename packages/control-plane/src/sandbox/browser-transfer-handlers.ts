import { normalizeBrowserRef } from "@muse/shared";
import { ToolExecutionError } from "../agent/tools.js";
import {
  buildSnapshotPayload,
  describeError,
} from "./browser-snapshot-format.js";
import {
  type BrowserToolExecutionContext,
  type BrowserToolExecutionDeps,
} from "./browser-tool-actions.js";
import {
  BROWSER_TOOL_NAMES,
  downloadArgsSchema,
  uploadArgsSchema,
} from "./browser-tool-schemas.js";

export type BrowserTransferToolName =
  | typeof BROWSER_TOOL_NAMES.download
  | typeof BROWSER_TOOL_NAMES.upload;

const TRANSFER_TOOL_NAMES = new Set<string>([
  BROWSER_TOOL_NAMES.download,
  BROWSER_TOOL_NAMES.upload,
]);

export function isBrowserTransferTool(
  toolName: string,
): toolName is BrowserTransferToolName {
  return TRANSFER_TOOL_NAMES.has(toolName);
}

export async function executeBrowserTransfer(
  toolName: BrowserTransferToolName,
  params: Record<string, unknown>,
  context: BrowserToolExecutionContext,
  deps: BrowserToolExecutionDeps,
): Promise<string> {
  const { sandbox, notifyState } = deps;
  if (toolName === BROWSER_TOOL_NAMES.download) {
    const parsed = downloadArgsSchema.parse(params);
    if (typeof sandbox.browserDownload !== "function") {
      throw new ToolExecutionError(
        "BROWSER_UNAVAILABLE: Sandbox does not expose browser download",
      );
    }
    try {
      const result = await sandbox.browserDownload(
        context.runId,
        {
          ...(parsed.ref !== undefined
            ? { ref: normalizeBrowserRef(parsed.ref) }
            : {}),
          ...(parsed.selector !== undefined
            ? { selector: parsed.selector }
            : {}),
          ...(parsed.url !== undefined ? { url: parsed.url } : {}),
          ...(parsed.savePath !== undefined
            ? { savePath: parsed.savePath }
            : {}),
          ...(parsed.timeoutMs !== undefined
            ? { timeoutMs: parsed.timeoutMs }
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

  const parsed = uploadArgsSchema.parse(params);
  if (typeof sandbox.browserUpload !== "function") {
    throw new ToolExecutionError(
      "BROWSER_UNAVAILABLE: Sandbox does not expose browser upload",
    );
  }
  try {
    const result = await sandbox.browserUpload(
      context.runId,
      {
        ...(parsed.ref !== undefined
          ? { ref: normalizeBrowserRef(parsed.ref) }
          : {}),
        ...(parsed.selector !== undefined
          ? { selector: parsed.selector }
          : {}),
        paths: parsed.paths,
        ...(parsed.timeoutMs !== undefined
          ? { timeoutMs: parsed.timeoutMs }
          : {}),
      },
      { signal: context.signal },
    );
    await notifyState();
    return JSON.stringify(
      {
        uploadedFiles: result.uploadedFiles,
        ...buildSnapshotPayload(result.snapshot),
      },
      null,
      2,
    );
  } catch (error) {
    throw new ToolExecutionError(describeError(error));
  }
}
