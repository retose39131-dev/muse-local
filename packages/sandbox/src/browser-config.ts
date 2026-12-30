import { constants as fsConstants } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";
import {
  normalizeBrowserRef as normalizeSharedBrowserRef,
} from "@muse/shared";

export class SandboxBrowserError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "SandboxBrowserError";
    this.code = code;
    this.status = status;
  }
}

export interface SandboxBrowserOptions {
  profileDir: string;
  workspaceRoot: string;
  executablePath?: string;
  headless?: boolean;
  proxyServer?: string | null;
  proxyBypassList?: string;
  ignoreHttpsErrors?: boolean;
  maxTextChars?: number;
  maxDownloadBytes?: number;
  defaultTimeoutMs?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  /** Idle timeout before the Browser Session self-destructs; 0 disables it. */
  idleTimeoutMs?: number;
}

const CHROMIUM_CANDIDATES = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

async function fileExists(target: string): Promise<boolean> {
  try {
    await access(target, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findChromiumExecutable(explicit?: string): Promise<string> {
  if (explicit && explicit.trim()) {
    const resolved = explicit.trim();
    if (await fileExists(resolved)) return resolved;
    throw new SandboxBrowserError(
      "BROWSER_EXECUTABLE_NOT_FOUND",
      `Configured Chromium executable is not available: ${resolved}`,
      500,
    );
  }
  for (const candidate of CHROMIUM_CANDIDATES) {
    if (await fileExists(candidate)) return candidate;
  }
  throw new SandboxBrowserError(
    "BROWSER_EXECUTABLE_NOT_FOUND",
    "No Chromium executable was found in the Sandbox. Install Chromium or set MUSE_CHROMIUM_BIN.",
    500,
  );
}

function envFlag(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  return raw.trim() === "1" || raw.trim().toLowerCase() === "true";
}

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

function parseNonNegativeInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

export function proxyFromEnvironment(): string | null {
  const raw =
    process.env.HTTPS_PROXY ??
    process.env.https_proxy ??
    process.env.HTTP_PROXY ??
    process.env.http_proxy;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function defaultBrowserOptions(
  workspaceRoot: string,
  profileDir?: string,
): SandboxBrowserOptions {
  const resolvedWorkspace = path.resolve(workspaceRoot);
  const defaultProfile =
    profileDir ??
    process.env.MUSE_SANDBOX_BROWSER_PROFILE?.trim() ??
    path.join(path.dirname(resolvedWorkspace), "browser-profile");
  const headlessFlag = envFlag(process.env.MUSE_SANDBOX_BROWSER_HEADLESS);
  const ignoreHttpsFlag = envFlag(process.env.MUSE_BROWSER_IGNORE_HTTPS_ERRORS);
  return {
    profileDir: path.resolve(defaultProfile),
    workspaceRoot: resolvedWorkspace,
    executablePath: process.env.MUSE_CHROMIUM_BIN?.trim() || undefined,
    headless: headlessFlag ?? !process.env.DISPLAY,
    proxyServer: process.env.MUSE_BROWSER_PROXY?.trim() || proxyFromEnvironment(),
    proxyBypassList:
      process.env.MUSE_BROWSER_PROXY_BYPASS?.trim() || "<-loopback>",
    ignoreHttpsErrors: ignoreHttpsFlag ?? false,
    maxTextChars: parsePositiveInt(process.env.MUSE_BROWSER_MAX_TEXT_CHARS),
    maxDownloadBytes: parsePositiveInt(
      process.env.MUSE_BROWSER_MAX_DOWNLOAD_BYTES,
    ),
    defaultTimeoutMs: parsePositiveInt(
      process.env.MUSE_BROWSER_DEFAULT_TIMEOUT_MS,
    ),
    viewportWidth: parsePositiveInt(process.env.MUSE_BROWSER_VIEWPORT_WIDTH),
    viewportHeight: parsePositiveInt(process.env.MUSE_BROWSER_VIEWPORT_HEIGHT),
    idleTimeoutMs: parseNonNegativeInt(
      process.env.MUSE_SANDBOX_BROWSER_IDLE_TIMEOUT_MS,
    ),
  };
}

export function clampTimeout(requested: number | undefined, fallback: number): number {
  const value = requested ?? fallback;
  return Math.min(60_000, Math.max(1_000, Math.floor(value)));
}

export function normalizeBrowserRef(raw: string): string {
  try {
    return normalizeSharedBrowserRef(raw);
  } catch {
    throw new SandboxBrowserError(
      "BROWSER_REF_INVALID",
      `Invalid browser element ref: ${raw}`,
      400,
    );
  }
}

export function sanitizeScreenshotPath(
  input: string | undefined,
  runId: string,
): string {
  const fallback = `screenshots/browser-${runId.replace(/[^a-zA-Z0-9._-]+/g, "_")}-${Date.now()}.png`;
  if (!input || !input.trim()) return fallback;
  const raw = input.trim().replace(/\\/g, "/");
  if (path.isAbsolute(raw) || raw.split("/").includes("..")) {
    throw new SandboxBrowserError(
      "PATH_ESCAPE",
      "Screenshot path must be relative to the Sandbox workspace",
      403,
    );
  }
  const normalized = path.posix.normalize(raw);
  if (normalized === "." || normalized.startsWith("../")) {
    throw new SandboxBrowserError(
      "PATH_ESCAPE",
      "Screenshot path escapes the Sandbox workspace",
      403,
    );
  }
  return normalized.endsWith(".png") ? normalized : `${normalized}.png`;
}
