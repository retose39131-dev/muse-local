import type {
  SearchProvider,
  SearchSettingsResponse,
  SearchSettingsUpdateRequest,
} from "@muse/shared";

export interface SearchSettingsDraft {
  provider: SearchProvider;
  searxngUrl: string;
  apiKeyDraft: string;
  clearApiKey: boolean;
}

export function isApiKeySearchProvider(
  provider: SearchProvider,
): provider is "tavily" | "brave" {
  return provider === "tavily" || provider === "brave";
}

export function buildSearchSettingsUpdateRequest(
  draft: SearchSettingsDraft,
): SearchSettingsUpdateRequest {
  const trimmedUrl = draft.searxngUrl.trim();
  const body: SearchSettingsUpdateRequest = {
    provider: draft.provider,
    searxngUrl: trimmedUrl.length > 0 ? trimmedUrl : null,
  };
  const trimmedKey = draft.apiKeyDraft.trim();
  if (draft.provider === "tavily") {
    if (trimmedKey.length > 0) {
      body.tavilyApiKey = trimmedKey;
    } else if (draft.clearApiKey) {
      body.tavilyApiKey = null;
    }
  } else if (draft.provider === "brave") {
    if (trimmedKey.length > 0) {
      body.braveApiKey = trimmedKey;
    } else if (draft.clearApiKey) {
      body.braveApiKey = null;
    }
  }
  return body;
}

export function isSearchSettingsDraftDirty(
  draft: SearchSettingsDraft,
  settings: SearchSettingsResponse | null,
): boolean {
  return (
    draft.provider !== settings?.provider ||
    draft.searxngUrl.trim() !== (settings?.searxngUrl ?? "") ||
    (isApiKeySearchProvider(draft.provider) &&
      (draft.apiKeyDraft.trim().length > 0 || draft.clearApiKey))
  );
}
