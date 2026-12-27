import type {
  BrowserPermissionsResponse,
  BrowserPermissionsUpdateRequest,
  BudgetSettingsResponse,
  BudgetSettingsUpdateRequest,
  HeartbeatSettingsResponse,
  HeartbeatSettingsUpdateRequest,
  OwnerSettingsResponse,
  OwnerSettingsUpdateRequest,
  ModelRole,
  ModelRouteResponse,
  ModelSettingsResponse,
  CustomProviderCreateRequest,
  CustomProviderUpdateRequest,
  ProviderModelsFetchResponse,
  ProviderTestResponse,
  ProviderKeyResponse,
  PermissionPresetsResponse,
  PermissionPresetsUpdateRequest,
  PermissionsOverviewResponse,
  PermissionsResetResponse,
  SearchSettingsResponse,
  SearchSettingsUpdateRequest,
  SearchTestRequest,
  SearchTestResponse,
  UsageOverviewResponse,
  UsageRecordListResponse,
} from "@muse/shared";
import { request } from "./http";

export const settingsApi = {
  usageOverview: () =>
    request<UsageOverviewResponse>("/api/usage/overview"),
  usageRecords: (params: {
    role?: string;
    threadId?: string;
    runId?: string;
    limit?: number;
  } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<UsageRecordListResponse>(`/api/usage/records${suffix}`);
  },
  usageBudgets: () =>
    request<BudgetSettingsResponse>("/api/usage/budgets"),
  updateUsageBudgets: (body: BudgetSettingsUpdateRequest) =>
    request<BudgetSettingsResponse>("/api/usage/budgets", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  modelSettings: () =>
    request<ModelSettingsResponse>("/api/settings/models"),
  searchSettings: () =>
    request<SearchSettingsResponse>("/api/settings/search"),
  updateSearchSettings: (body: SearchSettingsUpdateRequest) =>
    request<SearchSettingsResponse>("/api/settings/search", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  testSearchSettings: (body: SearchTestRequest = {}) =>
    request<SearchTestResponse>("/api/settings/search/test", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  createCustomProvider: (body: CustomProviderCreateRequest) =>
    request<ProviderKeyResponse>("/api/settings/models/providers", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateCustomProvider: (provider: string, body: CustomProviderUpdateRequest) =>
    request<ProviderKeyResponse>(
      `/api/settings/models/providers/${encodeURIComponent(provider)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deleteProvider: (provider: string) =>
    request<ProviderKeyResponse>(
      `/api/settings/models/providers/${encodeURIComponent(provider)}`,
      { method: "DELETE" },
    ),
  testProvider: (provider: string) =>
    request<ProviderTestResponse>(
      `/api/settings/models/providers/${encodeURIComponent(provider)}/test`,
      { method: "POST" },
    ),
  fetchProviderModels: (provider: string) =>
    request<ProviderModelsFetchResponse>(
      `/api/settings/models/providers/${encodeURIComponent(provider)}/models/fetch`,
      { method: "POST" },
    ),
  addProviderModel: (provider: string, model: string) =>
    request<ProviderKeyResponse>(
      `/api/settings/models/providers/${encodeURIComponent(provider)}/models`,
      {
        method: "POST",
        body: JSON.stringify({ model }),
      },
    ),
  removeProviderModel: (provider: string, model: string) =>
    request<ProviderKeyResponse>(
      `/api/settings/models/providers/${encodeURIComponent(provider)}/models`,
      {
        method: "DELETE",
        body: JSON.stringify({ model }),
      },
    ),
  saveProviderKey: (provider: string, apiKey: string) =>
    request<ProviderKeyResponse>(
      `/api/settings/models/providers/${provider}`,
      {
        method: "PUT",
        body: JSON.stringify({ apiKey }),
      },
    ),
  deleteProviderKey: (provider: string) =>
    request<ProviderKeyResponse>(
      `/api/settings/models/providers/${provider}`,
      { method: "DELETE" },
    ),
  saveModelRoute: (
    role: ModelRole,
    provider: string,
    model: string,
  ) =>
    request<ModelRouteResponse>(`/api/settings/models/routes/${role}`, {
      method: "PUT",
      body: JSON.stringify({ provider, model }),
    }),
  browserPermissions: () =>
    request<BrowserPermissionsResponse>("/api/settings/browser-permissions"),
  updateBrowserPermissions: (body: BrowserPermissionsUpdateRequest) =>
    request<BrowserPermissionsResponse>("/api/settings/browser-permissions", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  permissionPresets: () =>
    request<PermissionPresetsResponse>("/api/settings/permission-presets"),
  updatePermissionPresets: (body: PermissionPresetsUpdateRequest) =>
    request<PermissionPresetsResponse>("/api/settings/permission-presets", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  permissionsOverview: () =>
    request<PermissionsOverviewResponse>("/api/settings/permissions-overview"),
  resetPermissions: () =>
    request<PermissionsResetResponse>("/api/settings/permissions/reset", {
      method: "POST",
    }),
  ownerSettings: () =>
    request<OwnerSettingsResponse>("/api/settings/owner"),
  updateOwnerSettings: (body: OwnerSettingsUpdateRequest) =>
    request<OwnerSettingsResponse>("/api/settings/owner", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  heartbeatSettings: () =>
    request<HeartbeatSettingsResponse>("/api/heartbeat/settings"),
  updateHeartbeatSettings: (body: HeartbeatSettingsUpdateRequest) =>
    request<HeartbeatSettingsResponse>("/api/heartbeat/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
};
