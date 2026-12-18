import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadMasterKey } from "./vault/master-key.js";

const DEFAULT_APPROVAL_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export const CONTROL_PLANE_VERSION = "0.1.0";
export const DEFAULT_CONTROL_PORT = 8787;
export const DEFAULT_SENTINEL_PROXY_PORT = 8790;
export const DEFAULT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export type CookieSecurePreference = boolean | "auto";

export interface ControlPlaneConfig {
  host: string;
  port: number;
  version: string;
  dataDir: string;
  dbPath: string;
  masterKey: Buffer;
  webDistDir: string;
  sandboxUrl: string | null;
  sandboxUrlFile: string | null;
  sandboxTimeoutMs: number;
  sessionTtlMs: number;
  cookieSecure: CookieSecurePreference;
  approvalTimeoutMs: number;
  caDir: string;
  sentinelProxyHost: string;
  sentinelProxyPort: number;
  sandboxVncUrl: string | undefined;
  sandboxVncPort: number;
}

export function defaultWebDistDir(): string {
  return fileURLToPath(new URL("../../web/dist", import.meta.url));
}

function parsePort(
  raw: string | undefined,
  fallback = DEFAULT_CONTROL_PORT,
  name = "PORT",
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid ${name}: ${raw}`);
  }
  return port;
}

function parsePositiveInteger(
  raw: string | undefined,
  fallback: number,
  name: string,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid ${name}: ${raw}`);
  }
  return value;
}

function parseCookieSecure(raw: string | undefined): CookieSecurePreference {
  if (raw === undefined || raw.trim() === "" || raw.trim() === "auto") {
    return "auto";
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new Error(`Invalid MUSE_COOKIE_SECURE: ${raw} (expected true, false or auto)`);
}

function parseSandboxUrl(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === "") return null;
  const value = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch (error) {
    throw new Error(`Invalid MUSE_SANDBOX_URL: ${raw}`, { cause: error });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Invalid MUSE_SANDBOX_URL protocol: ${parsed.protocol}`);
  }
  return value;
}

function parseSandboxUrlFile(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === "") return null;
  return path.resolve(raw.trim());
}

function parseSandboxVncUrl(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch (error) {
    throw new Error(`Invalid MUSE_SANDBOX_VNC_URL: ${raw}`, { cause: error });
  }
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new Error(
      `Invalid MUSE_SANDBOX_VNC_URL protocol: ${parsed.protocol}`,
    );
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ControlPlaneConfig {
  const host = env.MUSE_HOST?.trim() || "0.0.0.0";
  const port = parsePort(env.PORT);
  const dataDir = path.resolve(env.MUSE_DATA_DIR?.trim() || "./data");
  const rawDbPath = env.MUSE_DB_PATH?.trim();
  const dbPath =
    rawDbPath === ":memory:"
      ? rawDbPath
      : rawDbPath
        ? path.resolve(rawDbPath)
        : path.join(dataDir, "muse.sqlite3");
  const masterKey = loadMasterKey(env);
  const rawWebDist = env.MUSE_WEB_DIST?.trim();
  const webDistDir = rawWebDist
    ? path.resolve(rawWebDist)
    : defaultWebDistDir();
  const sandboxUrl = parseSandboxUrl(env.MUSE_SANDBOX_URL);
  const sandboxUrlFile = parseSandboxUrlFile(env.MUSE_SANDBOX_URL_FILE);
  const sandboxTimeoutMs = parsePositiveInteger(
    env.MUSE_SANDBOX_TIMEOUT_MS,
    3_000,
    "MUSE_SANDBOX_TIMEOUT_MS",
  );
  const sessionTtlSeconds = parsePositiveInteger(
    env.MUSE_SESSION_TTL_SECONDS,
    DEFAULT_SESSION_TTL_SECONDS,
    "MUSE_SESSION_TTL_SECONDS",
  );
  const cookieSecure = parseCookieSecure(env.MUSE_COOKIE_SECURE);
  const approvalTimeoutMs = parsePositiveInteger(
    env.MUSE_APPROVAL_TIMEOUT_MS,
    DEFAULT_APPROVAL_TIMEOUT_MS,
    "MUSE_APPROVAL_TIMEOUT_MS",
  );
  const caDir = path.resolve(
    env.MUSE_SENTINEL_CA_DIR?.trim() || path.join(dataDir, "sentinel-ca"),
  );
  const sentinelProxyHost =
    env.MUSE_SENTINEL_PROXY_HOST?.trim() || "127.0.0.1";
  const sentinelProxyPort = parsePort(
    env.MUSE_SENTINEL_PROXY_PORT,
    DEFAULT_SENTINEL_PROXY_PORT,
    "MUSE_SENTINEL_PROXY_PORT",
  );
  const sandboxVncUrl = parseSandboxVncUrl(env.MUSE_SANDBOX_VNC_URL);
  const sandboxVncPort = parsePort(
    env.MUSE_SANDBOX_VNC_PORT,
    6080,
    "MUSE_SANDBOX_VNC_PORT",
  );

  return {
    host,
    port,
    version: CONTROL_PLANE_VERSION,
    dataDir,
    dbPath,
    masterKey,
    webDistDir,
    sandboxUrl,
    sandboxUrlFile,
    sandboxTimeoutMs,
    sessionTtlMs: sessionTtlSeconds * 1000,
    cookieSecure,
    approvalTimeoutMs,
    caDir,
    sentinelProxyHost,
    sentinelProxyPort,
    sandboxVncUrl,
    sandboxVncPort,
  };
}
