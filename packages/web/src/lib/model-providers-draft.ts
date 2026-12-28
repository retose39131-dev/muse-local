import {
  MODEL_ROLES,
  type CustomProviderCreateRequest,
  type CustomProviderProtocol,
  type CustomProviderUpdateRequest,
  type ModelRole,
  type ModelSettingsResponse,
} from "@muse/shared";
import { type Translate } from "./i18n";
import { parseVaultHeadersInput } from "./vault-headers";

export { parseVaultHeadersInput as parseHeadersInput } from "./vault-headers";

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
    headers = parseVaultHeadersInput(input.headersInput, t);
  } catch (error) {
    return {
      ok: false,
      errorText:
        error instanceof Error ? error.message : t("Something went wrong"),
    };
  }
  const hasHeaders = Object.keys(headers).length > 0;
  if (input.headersInput.trim().length > 0 && !hasHeaders) {
    return {
      ok: false,
      errorText: t(
        "Enter at least one header or use Clear saved custom headers.",
      ),
    };
  }
  return {
    ok: true,
    name,
    baseUrl,
    apiKey,
    headers,
    hasHeaders,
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
