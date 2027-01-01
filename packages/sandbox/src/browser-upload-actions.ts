import { stat } from "node:fs/promises";
import type { SandboxBrowserUploadResult } from "@muse/shared";
import { resolveTarget } from "./browser-actions.js";
import {
  captureBrowserSnapshot,
  timeoutFor,
  type BrowserActionsHost,
} from "./browser-capture-actions.js";
import { SandboxBrowserError } from "./browser-config.js";
import { resolveTransferRunId } from "./browser-transfer-shared.js";
import {
  isNotFoundError,
  resolveSafeWorkspacePath,
} from "./workspace-paths.js";

export interface UploadBrowserInput {
  runId?: string;
  ref?: string;
  selector?: string;
  paths: string[];
  timeoutMs?: number;
}

async function resolveUploadFilePaths(
  workspaceRoot: string,
  paths: readonly string[],
): Promise<{ absolutePaths: string[]; relativePaths: string[] }> {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new SandboxBrowserError(
      "INVALID_UPLOAD_PATHS",
      "At least one workspace file path is required for browser.upload",
      400,
    );
  }
  const absolutePaths: string[] = [];
  const relativePaths: string[] = [];
  for (const rawPath of paths) {
    const resolved = await resolveSafeWorkspacePath(workspaceRoot, rawPath);
    if (resolved.relative === ".") {
      throw new SandboxBrowserError(
        "INVALID_PATH",
        "Cannot upload the workspace root directory",
        400,
      );
    }
    let info;
    try {
      info = await stat(resolved.absolute);
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new SandboxBrowserError(
          "FILE_NOT_FOUND",
          `Upload file "${resolved.relative}" was not found in the Sandbox workspace`,
          400,
        );
      }
      throw error;
    }
    if (!info.isFile()) {
      throw new SandboxBrowserError(
        "NOT_A_FILE",
        `Upload path "${resolved.relative}" is not a regular file`,
        400,
      );
    }
    absolutePaths.push(resolved.absolute);
    relativePaths.push(resolved.relative);
  }
  return { absolutePaths, relativePaths };
}

export async function uploadFiles(
  host: BrowserActionsHost,
  input: UploadBrowserInput,
): Promise<SandboxBrowserUploadResult> {
  const { absolutePaths, relativePaths } = await resolveUploadFilePaths(
    host.workspaceRoot,
    input.paths,
  );
  const runId = resolveTransferRunId(host, input.runId, "upload");
  const page = await host.ensurePage(runId);
  const timeout = timeoutFor(host, input.timeoutMs);
  const target = resolveTarget(page, input);
  await target.waitFor({ state: "attached", timeout });

  const isDirectFileInput = await target.evaluate(
    (el) =>
      el.tagName.toLowerCase() === "input" &&
      (el.getAttribute("type") ?? "").toLowerCase() === "file",
  );
  if (isDirectFileInput) {
    await target.setInputFiles(absolutePaths, { timeout });
  } else {
    const chooserPromise = page.waitForEvent("filechooser", { timeout });
    chooserPromise.catch(() => undefined);
    await target.click({ timeout });
    const fileChooser = await chooserPromise;
    await fileChooser.setFiles(absolutePaths);
  }

  await page
    .waitForLoadState("domcontentloaded", {
      timeout: Math.min(timeout, 2_000),
    })
    .catch(() => undefined);
  const snapshot = await captureBrowserSnapshot(host, runId, page);
  return {
    uploadedFiles: relativePaths,
    snapshot,
  };
}
