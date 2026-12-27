import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import path from "node:path";
import {
  sandboxHealthSchema,
  type SandboxHealthResponse,
  type SandboxRpcRequest,
} from "@muse/shared";
import {
  SandboxRpcError,
  type SandboxClientOptions,
  type SandboxHealthOutcome,
} from "./sandbox-client-types.js";

export type ResolvedSandboxTarget =
  | { ok: true; url: string }
  | { ok: false; detail: string };

export interface SandboxTransportConfig {
  readonly staticUrl: string | null;
  readonly urlFile: string | null;
  readonly timeoutMs: number;
}

export interface SandboxTransportSetup {
  config: SandboxTransportConfig;
  vncPort: number;
}

export function normalizeHttpUrl(
  raw: string,
  source: string,
): ResolvedSandboxTarget {
  const value = raw.trim().replace(/\/+$/, "");
  if (!value) {
    return { ok: false, detail: `${source} is empty` };
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, detail: `${source} is not a valid URL` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, detail: `${source} must use http or https` };
  }
  return { ok: true, url: value };
}

export function describeFailure(error: unknown, timeoutMs: number): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return `Sandbox health check timed out after ${timeoutMs}ms`;
    }
    return error.message || error.name;
  }
  return String(error);
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function createSandboxTransportConfig(
  optionsOrUrl?: string | null | SandboxClientOptions,
  timeoutMs = 3_000,
): SandboxTransportSetup {
  if (optionsOrUrl !== null && typeof optionsOrUrl === "object") {
    const trimmedUrl = optionsOrUrl.url?.trim() ?? "";
    const trimmedFile = optionsOrUrl.urlFile?.trim() ?? "";
    return {
      config: {
        staticUrl: trimmedUrl ? trimmedUrl.replace(/\/+$/, "") : null,
        urlFile: trimmedFile ? path.resolve(trimmedFile) : null,
        timeoutMs: optionsOrUrl.timeoutMs ?? 3_000,
      },
      vncPort: optionsOrUrl.vncPort ?? 6080,
    };
  }
  const trimmedUrl = optionsOrUrl?.trim() ?? "";
  return {
    config: {
      staticUrl: trimmedUrl ? trimmedUrl.replace(/\/+$/, "") : null,
      urlFile: null,
      timeoutMs,
    },
    vncPort: 6080,
  };
}

export function resolveSandboxTarget(
  config: Pick<SandboxTransportConfig, "staticUrl" | "urlFile">,
): ResolvedSandboxTarget {
  if (config.urlFile) {
    let raw: string;
    try {
      raw = readFileSync(config.urlFile, "utf8");
    } catch (error) {
      const missing =
        error instanceof Error &&
        "code" in error &&
        (error as { code?: unknown }).code === "ENOENT";
      if (!missing) {
        const reason = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          detail: `Sandbox URL file ${config.urlFile} is not readable (${reason})`,
        };
      }
      if (config.staticUrl) {
        return normalizeHttpUrl(config.staticUrl, "MUSE_SANDBOX_URL");
      }
      return {
        ok: false,
        detail: `Sandbox URL file ${config.urlFile} is not available yet`,
      };
    }

    if (raw.trim().length > 0) {
      return normalizeHttpUrl(raw, `Sandbox URL file ${config.urlFile}`);
    }
    if (config.staticUrl) {
      return normalizeHttpUrl(config.staticUrl, "MUSE_SANDBOX_URL");
    }
    return { ok: false, detail: `Sandbox URL file ${config.urlFile} is empty` };
  }

  if (config.staticUrl) {
    return normalizeHttpUrl(config.staticUrl, "MUSE_SANDBOX_URL");
  }
  return { ok: false, detail: "Sandbox RPC endpoint is not configured" };
}

export async function checkSandboxHealth(
  config: SandboxTransportConfig,
): Promise<SandboxHealthOutcome> {
  const target = resolveSandboxTarget(config);
  if (!target.ok) {
    return { ok: false, detail: target.detail };
  }

  const startedAt = performance.now();
  try {
    const response = await fetch(`${target.url}/health`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    if (!response.ok) {
      return {
        ok: false,
        detail: `Sandbox health check failed with HTTP ${response.status}`,
      };
    }
    const payload: unknown = await response.json();
    const parsed = sandboxHealthSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        ok: false,
        detail: "Sandbox returned an unexpected health response",
      };
    }
    return {
      ok: true,
      health: parsed.data as SandboxHealthResponse,
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
    };
  } catch (error) {
    return { ok: false, detail: describeFailure(error, config.timeoutMs) };
  }
}

export async function callSandboxRpc<T>(
  config: SandboxTransportConfig,
  request: SandboxRpcRequest,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  if (options.signal?.aborted) throw createAbortError();
  const target = resolveSandboxTarget(config);
  if (!target.ok) {
    throw new SandboxRpcError("SANDBOX_NOT_CONFIGURED", target.detail, 503);
  }

  const timeoutMs = options.timeoutMs ?? config.timeoutMs;
  const signals: AbortSignal[] = [AbortSignal.timeout(timeoutMs)];
  if (options.signal) signals.push(options.signal);

  let response: Response;
  try {
    response = await fetch(`${target.url}/rpc`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(request),
      signal: AbortSignal.any(signals),
    });
  } catch (error) {
    if (options.signal?.aborted) throw createAbortError();
    if (
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new SandboxRpcError(
        "SANDBOX_TIMEOUT",
        `Sandbox RPC timed out after ${timeoutMs}ms`,
        504,
      );
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new SandboxRpcError(
      "SANDBOX_UNREACHABLE",
      `Sandbox RPC is unreachable: ${reason}`,
      503,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new SandboxRpcError(
      "SANDBOX_INVALID_RESPONSE",
      `Sandbox returned a non-JSON response (HTTP ${response.status})`,
      response.status,
    );
  }

  if (
    payload &&
    typeof payload === "object" &&
    "ok" in payload &&
    (payload as { ok?: unknown }).ok === true &&
    response.ok
  ) {
    if (!("result" in payload)) {
      throw new SandboxRpcError(
        "SANDBOX_INVALID_RESPONSE",
        "Sandbox RPC response is missing a result",
        502,
      );
    }
    return (payload as { result: T }).result;
  }

  const errorObj =
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    (payload as { error?: unknown }).error &&
    typeof (payload as { error?: unknown }).error === "object"
      ? (payload as { error: { code?: unknown; message?: unknown } }).error
      : null;
  throw new SandboxRpcError(
    typeof errorObj?.code === "string" ? errorObj.code : "SANDBOX_RPC_ERROR",
    typeof errorObj?.message === "string"
      ? errorObj.message
      : `Sandbox RPC failed with HTTP ${response.status}`,
    response.status,
  );
}

export function resolveSandboxVncUrl(
  config: SandboxTransportConfig,
  vncPort: number,
): string | null {
  const target = resolveSandboxTarget(config);
  if (!target.ok) return null;
  try {
    const parsed = new URL(target.url);
    parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    parsed.port = String(vncPort);
    parsed.pathname = "/websockify";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}
