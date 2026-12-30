import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Download, Page, Response } from "playwright-core";
import {
  SANDBOX_MAX_BROWSER_DOWNLOAD_BYTES,
  type SandboxBrowserDownloadResult,
  type SandboxBrowserUploadResult,
} from "@muse/shared";
import { resolveTarget } from "./browser-actions.js";
import {
  captureBrowserSnapshot,
  timeoutFor,
  type BrowserActionsHost,
} from "./browser-capture-actions.js";
import { SandboxBrowserError } from "./browser-config.js";
import {
  isNotFoundError,
  resolveSafeWorkspacePath,
  type ResolvedWorkspacePath,
} from "./workspace-paths.js";

export interface DownloadBrowserInput {
  runId?: string;
  ref?: string;
  selector?: string;
  url?: string;
  savePath?: string;
  timeoutMs?: number;
}

export interface UploadBrowserInput {
  runId?: string;
  ref?: string;
  selector?: string;
  paths: string[];
  timeoutMs?: number;
}

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  ".csv": "text/csv",
  ".gif": "image/gif",
  ".gz": "application/gzip",
  ".htm": "text/html",
  ".html": "text/html",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".json": "application/json",
  ".md": "text/markdown",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".tar": "application/x-tar",
  ".txt": "text/plain",
  ".webp": "image/webp",
  ".xml": "application/xml",
  ".zip": "application/zip",
};

function maxDownloadBytesFor(host: BrowserActionsHost): number {
  const configured = host.maxDownloadBytes;
  if (typeof configured === "number" && Number.isFinite(configured) && configured > 0) {
    return Math.floor(configured);
  }
  return SANDBOX_MAX_BROWSER_DOWNLOAD_BYTES;
}

function resolveRunId(host: BrowserActionsHost, requested?: string, fallback = "transfer"): string {
  const trimmed = requested?.trim();
  if (trimmed) return trimmed;
  return host.getActiveRunId() ?? fallback;
}

export function sanitizeDownloadFilename(raw: string | undefined): string {
  const base = path.posix.basename((raw ?? "").replace(/\\/g, "/")).replace(/\0/g, "");
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 180);
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return `download-${Date.now()}.bin`;
  }
  return cleaned;
}

function filenameFromContentDisposition(header: string | undefined): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ""));
    } catch {
      return star[1].trim().replace(/^"|"$/g, "");
    }
  }
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i.exec(header);
  const candidate = plain?.[1] ?? plain?.[2];
  return candidate ? candidate.trim() : null;
}

function filenameFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const last = path.posix.basename(pathname);
    return last && last !== "/" ? last : "";
  } catch {
    return "";
  }
}

function inferMimeType(contentType: string | undefined, filename: string): string {
  if (contentType) {
    const normalized = contentType.split(";")[0]?.trim().toLowerCase();
    if (normalized) return normalized;
  }
  const ext = path.posix.extname(filename).toLowerCase();
  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
}

async function resolveDownloadDestination(
  workspaceRoot: string,
  savePath: string | undefined,
  suggestedFilename: string,
): Promise<ResolvedWorkspacePath> {
  const relativeInput = savePath?.trim()
    ? savePath.trim()
    : `downloads/${sanitizeDownloadFilename(suggestedFilename)}`;
  const resolved = await resolveSafeWorkspacePath(workspaceRoot, relativeInput);
  if (resolved.relative === ".") {
    throw new SandboxBrowserError(
      "INVALID_PATH",
      "Cannot save a download directly to the workspace root",
      400,
    );
  }
  try {
    const existing = await stat(resolved.absolute);
    if (existing.isDirectory()) {
      throw new SandboxBrowserError(
        "IS_DIRECTORY",
        `Download path "${resolved.relative}" is an existing directory`,
        400,
      );
    }
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
  }
  return resolved;
}

async function triggerUrlDownload(
  page: Page,
  url: string,
  timeout: number,
): Promise<{ download: Download | null; response: Response | null }> {
  const downloadPromise = page.waitForEvent("download", { timeout });
  downloadPromise.catch(() => undefined);

  const settled = await Promise.race([
    downloadPromise.then((download) => ({ kind: "download" as const, download })),
    page.goto(url, { timeout, waitUntil: "commit" }).then(
      (response) => ({ kind: "response" as const, response }),
      (error: unknown) => ({ kind: "error" as const, error }),
    ),
  ]);

  if (settled.kind === "download") {
    return { download: settled.download, response: null };
  }
  if (settled.kind === "error") {
    const message =
      settled.error instanceof Error ? settled.error.message : String(settled.error);
    if (/download is starting|err_aborted/i.test(message)) {
      try {
        const download = await downloadPromise;
        return { download, response: null };
      } catch (downloadError) {
        const dlMessage =
          downloadError instanceof Error
            ? downloadError.message
            : String(downloadError);
        throw new SandboxBrowserError(
          "DOWNLOAD_FAILED",
          `Failed to download from ${url}: ${dlMessage}`,
          502,
        );
      }
    }
    throw new SandboxBrowserError(
      "DOWNLOAD_FAILED",
      `Failed to download from ${url}: ${message}`,
      502,
    );
  }

  // Some servers emit the download event slightly after commit resolves.
  let delayTimer: ReturnType<typeof setTimeout> | undefined;
  const delayed = await Promise.race([
    downloadPromise.then((download) => download),
    new Promise<null>((resolve) => {
      delayTimer = setTimeout(() => resolve(null), 200);
    }),
  ]).finally(() => {
    if (delayTimer !== undefined) clearTimeout(delayTimer);
  });
  if (delayed) {
    return { download: delayed, response: null };
  }
  return { download: null, response: settled.response };
}

export async function downloadFile(
  host: BrowserActionsHost,
  input: DownloadBrowserInput,
): Promise<SandboxBrowserDownloadResult> {
  if (!input.ref && !input.selector && !input.url) {
    throw new SandboxBrowserError(
      "INVALID_TARGET",
      "At least one of ref, selector, or url is required for browser.download",
      400,
    );
  }
  // Validate caller-supplied savePath BEFORE triggering browser navigation/clicks.
  let preResolvedTarget: ResolvedWorkspacePath | null = null;
  if (input.savePath !== undefined) {
    preResolvedTarget = await resolveDownloadDestination(
      host.workspaceRoot,
      input.savePath,
      "download.bin",
    );
  }

  const runId = resolveRunId(host, input.runId, "download");
  const page = await host.ensurePage(runId);
  const timeout = timeoutFor(host, input.timeoutMs);
  const maxBytes = maxDownloadBytesFor(host);

  const responseMimeByUrl = new Map<string, string>();
  const onResponse = (res: Response): void => {
    const ct = res.headers()["content-type"];
    if (ct) responseMimeByUrl.set(res.url(), ct);
  };
  page.on("response", onResponse);

  try {
    let download: Download | null = null;
    let inlineResponse: Response | null = null;

    if (input.ref || input.selector) {
      const target = resolveTarget(page, input);
      const downloadPromise = page.waitForEvent("download", { timeout });
      downloadPromise.catch(() => undefined);
      await target.click({ timeout });
      download = await downloadPromise;
    } else if (input.url) {
      const outcome = await triggerUrlDownload(page, input.url, timeout);
      download = outcome.download;
      inlineResponse = outcome.response;
    }

    if (download) {
      const tempPath = await download.path();
      const failure = await download.failure();
      if (failure) {
        throw new SandboxBrowserError(
          "DOWNLOAD_FAILED",
          `Browser download failed: ${failure}`,
          502,
        );
      }
      if (tempPath) {
        const tempInfo = await stat(tempPath);
        if (tempInfo.size > maxBytes) {
          await download.delete().catch(() => undefined);
          throw new SandboxBrowserError(
            "DOWNLOAD_TOO_LARGE",
            `Downloaded file (${tempInfo.size} bytes) exceeds the ${maxBytes}-byte Sandbox limit`,
            413,
          );
        }
      }

      const rawSuggested = download.suggestedFilename() || filenameFromUrl(download.url());
      const suggestedFilename = sanitizeDownloadFilename(rawSuggested);
      const destination =
        preResolvedTarget ??
        (await resolveDownloadDestination(host.workspaceRoot, undefined, suggestedFilename));
      await mkdir(path.dirname(destination.absolute), { recursive: true });
      await download.saveAs(destination.absolute);
      const savedInfo = await stat(destination.absolute);
      if (savedInfo.size > maxBytes) {
        await unlink(destination.absolute).catch(() => undefined);
        throw new SandboxBrowserError(
          "DOWNLOAD_TOO_LARGE",
          `Downloaded file (${savedInfo.size} bytes) exceeds the ${maxBytes}-byte Sandbox limit`,
          413,
        );
      }

      const title = await page.title().catch(() => "");
      host.rememberTitle(runId, title);
      return {
        workspacePath: destination.relative,
        suggestedFilename,
        url: download.url(),
        size: savedInfo.size,
        mimeType: inferMimeType(responseMimeByUrl.get(download.url()), suggestedFilename),
        pageUrl: page.url(),
        title,
      };
    }

    if (!inlineResponse) {
      throw new SandboxBrowserError(
        "DOWNLOAD_FAILED",
        "No download or HTTP response was produced by the target URL",
        502,
      );
    }
    if (inlineResponse.status() >= 400) {
      throw new SandboxBrowserError(
        "DOWNLOAD_FAILED",
        `Download URL returned HTTP ${inlineResponse.status()}`,
        502,
      );
    }
    const headers = inlineResponse.headers();
    const declaredLength = Number(headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new SandboxBrowserError(
        "DOWNLOAD_TOO_LARGE",
        `Download payload (${declaredLength} bytes) exceeds the ${maxBytes}-byte Sandbox limit`,
        413,
      );
    }
    const body = await inlineResponse.body();
    if (body.byteLength > maxBytes) {
      throw new SandboxBrowserError(
        "DOWNLOAD_TOO_LARGE",
        `Download payload (${body.byteLength} bytes) exceeds the ${maxBytes}-byte Sandbox limit`,
        413,
      );
    }
    const rawSuggested =
      filenameFromContentDisposition(headers["content-disposition"]) ??
      filenameFromUrl(inlineResponse.url());
    const suggestedFilename = sanitizeDownloadFilename(rawSuggested);
    const destination =
      preResolvedTarget ??
      (await resolveDownloadDestination(host.workspaceRoot, undefined, suggestedFilename));
    await mkdir(path.dirname(destination.absolute), { recursive: true });
    await writeFile(destination.absolute, body);

    const title = await page.title().catch(() => "");
    host.rememberTitle(runId, title);
    return {
      workspacePath: destination.relative,
      suggestedFilename,
      url: inlineResponse.url(),
      size: body.byteLength,
      mimeType: inferMimeType(headers["content-type"], suggestedFilename),
      pageUrl: page.url(),
      title,
    };
  } finally {
    page.off("response", onResponse);
  }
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
  const runId = resolveRunId(host, input.runId, "upload");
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
