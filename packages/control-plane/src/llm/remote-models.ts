import type {
  ModelProviderId,
  ProviderProtocol,
} from "@muse/shared";

export const DEFAULT_PROVIDER_BASE_URLS: Record<ModelProviderId, string> = {
  anthropic: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openrouter: "https://openrouter.ai/api/v1",
};

export interface ProviderEndpointConfig {
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey: string;
  headers: Record<string, string>;
}

function isAnthropicProtocol(protocol: ProviderProtocol): boolean {
  return protocol === "anthropic" || protocol === "anthropic-compatible";
}

function buildHeaders(config: ProviderEndpointConfig): Headers {
  const headers = new Headers();
  headers.set("accept", "application/json");
  if (isAnthropicProtocol(config.protocol)) {
    if (config.apiKey) headers.set("x-api-key", config.apiKey);
    headers.set("anthropic-version", "2023-06-01");
  } else if (config.protocol === "gemini") {
    if (config.apiKey) headers.set("x-goog-api-key", config.apiKey);
  } else {
    if (config.apiKey) headers.set("authorization", `Bearer ${config.apiKey}`);
  }
  for (const [name, value] of Object.entries(config.headers)) {
    headers.set(name, value);
  }
  return headers;
}

function collectModelIds(payload: unknown): string[] {
  const candidates: unknown[] = [];
  if (Array.isArray(payload)) {
    candidates.push(...payload);
  } else if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) candidates.push(...record.data);
    if (Array.isArray(record.models)) candidates.push(...record.models);
  }
  const ids: string[] = [];
  for (const candidate of candidates) {
    let raw: unknown;
    if (typeof candidate === "string") {
      raw = candidate;
    } else if (candidate && typeof candidate === "object") {
      const item = candidate as Record<string, unknown>;
      raw = item.id ?? item.name ?? item.model;
    }
    if (typeof raw !== "string") continue;
    const id = raw.trim().replace(/^models\//, "");
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export async function fetchProviderModels(
  config: ProviderEndpointConfig,
  options: { timeoutMs?: number } = {},
): Promise<string[]> {
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const url = `${baseUrl}/models`;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? 10_000,
  );
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: buildHeaders(config),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new Error(
        `Provider /models request failed with HTTP ${response.status}${
          detail ? `: ${detail}` : ""
        }`,
      );
    }
    const payload = (await response.json()) as unknown;
    return collectModelIds(payload);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Provider /models request timed out");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function probeProviderConnectivity(
  config: ProviderEndpointConfig,
  options: { timeoutMs?: number } = {},
): Promise<{ ok: boolean; latencyMs: number; detail: string | null }> {
  const started = Date.now();
  try {
    await fetchProviderModels(config, options);
    return { ok: true, latencyMs: Date.now() - started, detail: null };
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "Provider probe failed";
    return { ok: false, latencyMs: Date.now() - started, detail };
  }
}
