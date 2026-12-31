import { z } from "zod";
import { ToolExecutionError } from "../agent/tools.js";
import {
  assertPublicHttpUrl,
  assertPublicHttpUrlSyntax,
  SsrfBlockedError,
} from "../web/ssrf.js";

export class SentinelBlockedError extends ToolExecutionError {
  constructor(message: string) {
    super(message);
    this.name = "SentinelBlockedError";
  }
}

export class InjectedToolError extends ToolExecutionError {
  constructor(message: string) {
    super(message);
    this.name = "InjectedToolError";
  }
}

export function isAbortLike(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === "AbortError");
}

export function parseToolParams<T>(schema: z.ZodType<T>, rawParams: unknown): T {
  const parsed = schema.safeParse(rawParams);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "params"}: ${issue.message}`)
      .join("; ");
    throw new ToolExecutionError(`INVALID_ARGUMENTS: ${detail}`);
  }
  return parsed.data;
}

export function parseHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/**
 * Synchronous URL syntax & literal-host SSRF validation. Rejects malformed URLs,
 * non-http(s) schemes, embedded credentials, loopback/private/metadata IPs, and
 * internal host suffixes unless `allowPrivateUrls` is explicitly enabled.
 */
export function assertAllowedUrlSyntax(raw: string, allowPrivateUrls = false): URL {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ToolExecutionError("INVALID_URL: URL must be a valid http or https URL");
  }
  if (allowPrivateUrls) {
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      throw new ToolExecutionError("INVALID_URL: URL must be a valid http or https URL");
    }
    return parsed;
  }
  try {
    return assertPublicHttpUrlSyntax(trimmed);
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw new ToolExecutionError(error.message);
    throw error;
  }
}

/**
 * Full SSRF validation (syntax + DNS private-address resolution check) used for
 * browser navigation URLs unless `allowPrivateUrls` is explicitly enabled.
 */
export async function assertAllowedBrowseUrl(raw: string, allowPrivateUrls = false): Promise<URL> {
  const syntaxChecked = assertAllowedUrlSyntax(raw, allowPrivateUrls);
  if (allowPrivateUrls) return syntaxChecked;
  try {
    return await assertPublicHttpUrl(syntaxChecked.toString());
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw new ToolExecutionError(error.message);
    throw error;
  }
}

export function parseJsonObjectFromOutput(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(candidate);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(trimmed);
  if (direct) return direct;
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  return first >= 0 && last > first ? tryParse(trimmed.slice(first, last + 1)) : null;
}
