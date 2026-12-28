import {
  MODEL_ROLES,
  type CustomProviderCreateRequest,
  type CustomProviderProtocol,
  type CustomProviderUpdateRequest,
  type ModelRole,
  type ModelSettingsResponse,
} from "@muse/shared";
import { translateError, type Translate } from "./i18n";

export type RouteDraft = { provider: string; model: string };

export interface RouteSelection {
  role: ModelRole;
  provider: string;
  model: string;
}

export interface CustomProviderDraftInput {
  editingProviderId: string | null;
  name: string;
  baseUrl: string;
  apiKey: string;
  headersInput: string;
  clearHeaders?: boolean;
}

export interface ValidatedCustomProviderDraft {
  name: string;
  baseUrl: string;
  apiKey: string;
  headers: Record<string, string>;
  hasHeaders: boolean;
  clearHeaders: boolean;
}

export type CustomProviderDraftValidation =
  | ({ ok: true } & ValidatedCustomProviderDraft)
  | { ok: false; errorText: string };

export function defaultRouteDrafts(
  settings: ModelSettingsResponse,
): Record<ModelRole, RouteDraft> {
  const fallbackProvider =
    settings.providers.find((provider) => provider.configured) ??
    settings.providers[0];
  const result = {} as Record<ModelRole, RouteDraft>;
  for (const role of MODEL_ROLES) {
    const route = settings.routes[role];
    if (route.provider && route.model) {
      result[role] = { provider: route.provider, model: route.model };
    } else {
      result[role] = {
        provider: fallbackProvider?.id ?? "anthropic",
        model:
          fallbackProvider?.defaultModel ||
          fallbackProvider?.models[0] ||
          "",
      };
    }
  }
  return result;
}

export function resolveRouteSelection(
  role: ModelRole,
  draft: RouteDraft,
  customModel?: string,
): RouteSelection | null {
  const model = customModel?.trim() || draft.model;
  if (!model) return null;
  return { role, provider: draft.provider, model };
}

export function parseHeadersInput(
  raw: string,
  t: Translate = translateError,
): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(t("Headers JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") {
        throw new Error(t("Header {key} must be a string", { key }));
      }
      result[key] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const line of trimmed.split("\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

export function validateCustomProviderDraft(
  input: CustomProviderDraftInput,
  t: Translate,
): CustomProviderDraftValidation {
  const name = input.name.trim();
  const baseUrl = input.baseUrl.trim();
  const apiKey = input.apiKey.trim();
  if (input.editingProviderId) {
    if (!name || !baseUrl) {
      return {
        ok: false,
        errorText: t("Name and Base URL are required."),
      };
    }
  } else if (!name || !baseUrl || !apiKey) {
    return {
      ok: false,
      errorText: t("Name, Base URL and API key are required."),
    };
  }
  let headers: Record<string, string>;
  try {
    headers = parseHeadersInput(input.headersInput, t);
  } catch (error) {
    return {
      ok: false,
      errorText:
        error instanceof Error ? error.message : t("Something went wrong"),
    };
  }
  return {
    ok: true,
    name,
    baseUrl,
    apiKey,
    headers,
    hasHeaders: input.headersInput.trim().length > 0,
    clearHeaders: input.clearHeaders === true,
  };
}

export function buildCustomProviderCreateRequest(
  validated: ValidatedCustomProviderDraft,
  protocol: CustomProviderProtocol,
): CustomProviderCreateRequest {
  return {
    name: validated.name,
    protocol,
    baseUrl: validated.baseUrl,
    apiKey: validated.apiKey,
    ...(validated.hasHeaders ? { headers: validated.headers } : {}),
  };
}

export function buildCustomProviderUpdateRequest(
  validated: ValidatedCustomProviderDraft,
  protocol: CustomProviderProtocol,
): CustomProviderUpdateRequest {
  return {
    name: validated.name,
    protocol,
    baseUrl: validated.baseUrl,
    ...(validated.apiKey ? { apiKey: validated.apiKey } : {}),
    ...(validated.hasHeaders
      ? { headers: validated.headers }
      : validated.clearHeaders
        ? { headers: null }
        : {}),
  };
}
