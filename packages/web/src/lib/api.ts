import type {
  ApiErrorBody,
  ApprovalDecisionRequest,
  ApprovalListResponse,
  ApprovalResponse,
  ApprovalRevokeResponse,
  ApprovalHistoryFilter,
  ApprovalStatus,
  ActivitiesResponse,
  ArtifactListResponse,
  AssistantProfileResponse,
  AssistantProfileUpdateRequest,
  AssistantSoulResponse,
  AssistantSoulUpdateRequest,
  AssistantStatusResponse,
  ArtifactKind,
  AttachmentListResponse,
  AttachmentResponse,
  AuditLogListResponse,
  BrowserClearCookiesResponse,
  BrowserPermissionsResponse,
  BrowserPermissionsUpdateRequest,
  BrowserReleaseResponse,
  BrowserStateResponse,
  BrowserTakeoverResponse,
  AuthStatusResponse,
  DataExportResponse,
  DataResetResponse,
  SessionListResponse,
  BudgetRelaxRequest,
  BudgetSettingsResponse,
  BudgetSettingsUpdateRequest,
  ConnectorListResponse,
  ConnectorPermissionsResponse,
  ConnectorPermissionsUpdateRequest,
  ConnectorResponse,
  FeedPostListResponse,
  FeedPostProvenanceResponse,
  FeedPostResponse,
  FeedPostUpdateRequest,
  FeedSettingsResponse,
  FeedSettingsUpdateRequest,
  GmailInboxResponse,
  GoalCreateRequest,
  GoalListResponse,
  GoalResponse,
  GoalUpdateRequest,
  GoogleCredentialsRequest,
  HeartbeatSettingsResponse,
  HeartbeatSettingsUpdateRequest,
  IdeaGenerateRequest,
  IdeaGenerateResponse,
  IdeaListResponse,
  IdeaResponse,
  IdeaUpdateRequest,
  MainChatStateResponse,
  McpServerCreateRequest,
  McpServerListResponse,
  McpServerResponse,
  McpServerTestResponse,
  McpServerUpdateRequest,
  McpToolPolicyResponse,
  MemoryCreateRequest,
  MemoryImportRequest,
  MemoryImportResponse,
  MemoryListResponse,
  MemoryResponse,
  MemorySettingsResponse,
  MemorySettingsUpdateRequest,
  MemoryUpdateRequest,
  MessageReactionResponse,
  SelectMessageOptionResponse,
  NotificationLogListResponse,
  NotificationSettingsResponse,
  NotificationSettingsUpdateRequest,
  NotificationTestResponse,
  OwnerSettingsResponse,
  OwnerSettingsUpdateRequest,
  PasskeyAvailabilityResponse,
  PasskeyListResponse,
  PasskeyLoginVerifyRequest,
  PasskeyOptionsResponse,
  PasskeyRegisterVerifyRequest,
  PasskeyResponse,
  PushSubscriptionListResponse,
  PushSubscriptionRequest,
  PushSubscriptionResponse,
  RoutineCreateRequest,
  RoutineListResponse,
  RoutineResponse,
  RoutineRunResponse,
  RoutineUpdateRequest,
  VapidPublicKeyResponse,
  WebhookCreateRequest,
  WebhookListResponse,
  WebhookResponse,
  WebhookTestResponse,
  WebhookUpdateRequest,
  WebsiteCredentialCreateRequest,
  WebsiteCredentialListResponse,
  WebsiteCredentialResponse,
  WebsiteCredentialRevealResponse,
  WebsiteCredentialUpdateRequest,
  ModelRole,
  ModelRouteResponse,
  ModelSettingsResponse,
  PolicyCreateRequest,
  PolicyListResponse,
  CustomProviderCreateRequest,
  CustomProviderUpdateRequest,
  ProviderModelsFetchResponse,
  ProviderTestResponse,
  RunDetailResponse,
  PolicyResponse,
  PolicyUpdateRequest,
  ProviderKeyResponse,
  PassthroughDomainCreateRequest,
  PassthroughDomainListResponse,
  PassthroughDomainResponse,
  PermissionPresetsResponse,
  PermissionPresetsUpdateRequest,
  PermissionsOverviewResponse,
  PermissionsResetResponse,
  StandInTokenCreateRequest,
  StandInTokenListResponse,
  StandInTokenResponse,
  RunDto,
  SandboxResetRequest,
  SandboxResetResponse,
  SearchSettingsResponse,
  SearchSettingsUpdateRequest,
  SearchTestRequest,
  SearchTestResponse,
  SandboxListDirectoryResult,
  SandboxReadFileResult,
  SendMessageResponse,
  ThreadCommandRequest,
  ThreadCommandResponse,
  SessionResponse,
  SystemActivityResponse,
  SystemFileContentResponse,
  SystemFilesListResponse,
  SystemFileWriteRequest,
  SystemOverviewResponse,
  ThreadListResponse,
  ThreadResponse,
  ThreadUpdateRequest,
  UsageOverviewResponse,
  UsageRecordListResponse,
} from "@muse/shared";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parsePayload(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function fetchWithError<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ApiError(0, "NETWORK_ERROR", `Cannot reach Control Plane (${detail})`);
  }
  const payload = await parsePayload(response);
  if (!response.ok) {
    const body = payload as Partial<ApiErrorBody> | null;
    const error = body?.error;
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN_ERROR",
      error?.message ?? `Request failed with HTTP ${response.status}`,
      error?.details,
    );
  }
  return payload as T;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ApiError(0, "NETWORK_ERROR", `Cannot reach Control Plane (${detail})`);
  }

  const payload = await parsePayload(response);
  if (!response.ok) {
    const body = payload as Partial<ApiErrorBody> | null;
    const error = body?.error;
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN_ERROR",
      error?.message ?? `Request failed with HTTP ${response.status}`,
      error?.details,
    );
  }
  return payload as T;
}

export const api = {
  authStatus: () => request<AuthStatusResponse>("/api/auth/status"),
  me: () => request<SessionResponse>("/api/auth/me"),
  sessions: () => request<SessionListResponse>("/api/auth/sessions"),
  revokeSession: (sessionId: string) =>
    request<void>(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),
  setup: (password: string) =>
    request<SessionResponse>("/api/auth/setup", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  login: (password: string) =>
    request<SessionResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    request<void>("/api/auth/logout", {
      method: "POST",
    }),
  passkeyAvailability: () =>
    request<PasskeyAvailabilityResponse>("/api/auth/passkeys/availability"),
  passkeys: () => request<PasskeyListResponse>("/api/auth/passkeys"),
  passkeyRegisterOptions: () =>
    request<PasskeyOptionsResponse>("/api/auth/passkeys/register/options", {
      method: "POST",
    }),
  registerPasskey: (body: PasskeyRegisterVerifyRequest) =>
    request<PasskeyResponse>("/api/auth/passkeys/register/verify", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  renamePasskey: (passkeyId: string, name: string) =>
    request<PasskeyResponse>(
      `/api/auth/passkeys/${encodeURIComponent(passkeyId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ name }),
      },
    ),
  deletePasskey: (passkeyId: string) =>
    request<void>(`/api/auth/passkeys/${encodeURIComponent(passkeyId)}`, {
      method: "DELETE",
    }),
  passkeyLoginOptions: () =>
    request<PasskeyOptionsResponse>("/api/auth/passkeys/login/options", {
      method: "POST",
    }),
  loginWithPasskey: (body: PasskeyLoginVerifyRequest) =>
    request<SessionResponse>("/api/auth/passkeys/login/verify", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  assistantProfile: () =>
    request<AssistantProfileResponse>("/api/assistant/profile"),
  assistantStatus: () =>
    request<AssistantStatusResponse>("/api/assistant/status"),
  updateAssistantProfile: (body: AssistantProfileUpdateRequest) =>
    request<AssistantProfileResponse>("/api/assistant/profile", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  assistantSoul: () =>
    request<AssistantSoulResponse>("/api/assistant/soul"),
  updateAssistantSoul: (body: AssistantSoulUpdateRequest) =>
    request<AssistantSoulResponse>("/api/assistant/soul", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  goals: () => request<GoalListResponse>("/api/goals"),
  feedPosts: (limit = 100) =>
    request<FeedPostListResponse>(`/api/feed?limit=${limit}`),
  feedSettings: () => request<FeedSettingsResponse>("/api/feed/settings"),
  updateFeedSettings: (body: FeedSettingsUpdateRequest) =>
    request<FeedSettingsResponse>("/api/feed/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  updateFeedPost: (postId: string, body: FeedPostUpdateRequest) =>
    request<FeedPostResponse>(`/api/feed/${encodeURIComponent(postId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  likeFeedPost: (postId: string, liked?: boolean) =>
    request<FeedPostResponse>(
      `/api/feed/${encodeURIComponent(postId)}/like`,
      {
        method: "PATCH",
        body: JSON.stringify(liked === undefined ? {} : { liked }),
      },
    ),
  deleteFeedPost: (postId: string) =>
    request<void>(`/api/feed/${encodeURIComponent(postId)}`, {
      method: "DELETE",
    }),
  feedProvenance: (postId: string) =>
    request<FeedPostProvenanceResponse>(
      `/api/feed/${encodeURIComponent(postId)}/provenance`,
    ),
  ideas: () => request<IdeaListResponse>("/api/ideas"),
  updateIdea: (ideaId: string, body: IdeaUpdateRequest) =>
    request<IdeaResponse>(`/api/ideas/${encodeURIComponent(ideaId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  generateIdeas: (body: IdeaGenerateRequest = {}) =>
    request<IdeaGenerateResponse>("/api/ideas/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  createGoal: (body: GoalCreateRequest) =>
    request<GoalResponse>("/api/goals", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateGoal: (goalId: string, body: GoalUpdateRequest) =>
    request<GoalResponse>(`/api/goals/${encodeURIComponent(goalId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteGoal: (goalId: string) =>
    request<void>(`/api/goals/${encodeURIComponent(goalId)}`, {
      method: "DELETE",
    }),
  sandboxFiles: (dirPath = ".") => {
    const query = new URLSearchParams({ path: dirPath });
    return request<SandboxListDirectoryResult>(
      `/api/sandbox/files?${query.toString()}`,
    );
  },
  sandboxFileContent: (filePath: string) => {
    const query = new URLSearchParams({ path: filePath });
    return request<SandboxReadFileResult>(
      `/api/sandbox/files/content?${query.toString()}`,
    );
  },
  sandboxFileRawUrl: (filePath: string, download = false) => {
    const query = new URLSearchParams({ path: filePath });
    if (download) query.set("download", "1");
    return `/api/sandbox/files/raw?${query.toString()}`;
  },
  deleteSandboxFile: (filePath: string) => {
    const query = new URLSearchParams({ path: filePath });
    return fetchWithError<void>(`/api/sandbox/files?${query.toString()}`, {
      method: "DELETE",
    });
  },
  systemFiles: () => request<SystemFilesListResponse>("/api/system-files"),
  systemFileContent: (filePath: string) => {
    const query = new URLSearchParams({ path: filePath });
    return request<SystemFileContentResponse>(
      `/api/system-files/content?${query.toString()}`,
    );
  },
  saveSystemFileContent: (filePath: string, content: string) => {
    const body: SystemFileWriteRequest = { path: filePath, content };
    return request<SystemFileContentResponse>("/api/system-files/content", {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },
  activities: (params: { threadId?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.threadId) query.set("threadId", params.threadId);
    if (params.limit) query.set("limit", String(params.limit));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ActivitiesResponse>(`/api/activities${suffix}`);
  },
  runDetail: (runId: string) =>
    request<RunDetailResponse>(`/api/runs/${encodeURIComponent(runId)}/detail`),
  systemOverview: () =>
    request<SystemOverviewResponse>("/api/system/overview"),
  systemActivity: () =>
    request<SystemActivityResponse>("/api/system/activity"),
  mainChatState: () =>
    request<MainChatStateResponse>("/api/threads/main"),
  sendMainMessage: (content: string) =>
    request<SendMessageResponse>("/api/threads/main/messages", {
      method: "POST",
      body: JSON.stringify({ content }),
    }),
  threads: (
    params: {
      q?: string;
      archived?: "active" | "archived" | "all";
      kind?: "main" | "side";
    } = {},
  ) => {
    const query = new URLSearchParams();
    if (params.q) query.set("q", params.q);
    if (params.archived) query.set("archived", params.archived);
    if (params.kind) query.set("kind", params.kind);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ThreadListResponse>(`/api/threads${suffix}`);
  },
  createThread: (title?: string) =>
    request<ThreadResponse>("/api/threads", {
      method: "POST",
      body: JSON.stringify(title ? { title } : {}),
    }),
  updateThread: (threadId: string, body: ThreadUpdateRequest) =>
    request<ThreadResponse>(
      `/api/threads/${encodeURIComponent(threadId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  deleteThread: (threadId: string) =>
    request<void>(`/api/threads/${encodeURIComponent(threadId)}`, {
      method: "DELETE",
    }),
  threadState: (threadId: string) =>
    request<MainChatStateResponse>(
      `/api/threads/${encodeURIComponent(threadId)}`,
    ),
  sendThreadMessage: (
    threadId: string,
    content: string,
    attachmentIds?: string[],
    replyToMessageId?: number | null,
  ) =>
    request<SendMessageResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content,
          ...(attachmentIds && attachmentIds.length > 0
            ? { attachmentIds }
            : {}),
          ...(replyToMessageId ? { replyToMessageId } : {}),
        }),
      },
    ),
  threadCommand: (threadId: string, body: ThreadCommandRequest) =>
    request<ThreadCommandResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/commands`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  markThreadRead: (threadId: string) =>
    request<ThreadResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/read`,
      { method: "POST" },
    ),
  selectThreadOption: (
    threadId: string,
    messageId: number,
    option: string,
  ) =>
    request<SelectMessageOptionResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}/selected-option`,
      { method: "POST", body: JSON.stringify({ option }) },
    ),
  addMessageReaction: (threadId: string, messageId: number, emoji: string) =>
    request<MessageReactionResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}/reactions`,
      { method: "POST", body: JSON.stringify({ emoji }) },
    ),
  removeMessageReaction: (
    threadId: string,
    messageId: number,
    emoji: string,
  ) =>
    request<MessageReactionResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}/reactions?emoji=${encodeURIComponent(emoji)}`,
      { method: "DELETE" },
    ),
  deleteThreadMessage: (threadId: string, messageId: number) =>
    request<void>(
      `/api/threads/${encodeURIComponent(threadId)}/messages/${messageId}`,
      { method: "DELETE" },
    ),
  threadAttachments: (threadId: string) =>
    request<AttachmentListResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/attachments`,
    ),
  uploadAttachment: (threadId: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return fetchWithError<AttachmentResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/attachments`,
      {
        method: "POST",
        body: form,
        headers: { accept: "application/json" },
      },
    );
  },
  artifacts: (params: { kind?: ArtifactKind; q?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.kind) query.set("kind", params.kind);
    if (params.q) query.set("q", params.q);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ArtifactListResponse>(`/api/artifacts${suffix}`);
  },
  deleteArtifact: (artifactId: string) =>
    request<void>(`/api/artifacts/${encodeURIComponent(artifactId)}`, {
      method: "DELETE",
    }),
  artifactContentUrl: (artifactId: string, download = false) =>
    `/api/artifacts/${encodeURIComponent(artifactId)}/content${download ? "?download=1" : ""}`,
  artifactText: async (artifactId: string): Promise<string> => {
    let response: Response;
    try {
      response = await fetch(
        `/api/artifacts/${encodeURIComponent(artifactId)}/content`,
        {
          credentials: "same-origin",
          headers: { accept: "text/plain, text/markdown, text/csv, */*" },
        },
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        `Cannot reach Control Plane (${detail})`,
      );
    }
    if (!response.ok) {
      const text = await response.text();
      let message = `Request failed with HTTP ${response.status}`;
      try {
        const body = JSON.parse(text) as Partial<ApiErrorBody>;
        if (body.error?.message) message = body.error.message;
      } catch {
        // Keep fallback message.
      }
      throw new ApiError(response.status, "UNKNOWN_ERROR", message);
    }
    return await response.text();
  },
  resetSandbox: (body: SandboxResetRequest = {}) =>
    request<SandboxResetResponse>("/api/sandbox/reset", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  exportData: () => request<DataExportResponse>("/api/data/export"),
  resetData: (confirmation: string) =>
    request<DataResetResponse>("/api/data/reset", {
      method: "POST",
      body: JSON.stringify({ confirmation }),
    }),
  pauseRun: (runId: string) =>
    request<RunDto>(`/api/runs/${encodeURIComponent(runId)}/pause`, {
      method: "POST",
    }),
  cancelRun: (runId: string) =>
    request<RunDto>(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
      method: "POST",
    }),
  relaxRunBudget: (runId: string, body: BudgetRelaxRequest = {}) =>
    request<RunDto>(
      `/api/runs/${encodeURIComponent(runId)}/budget/relax`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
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
  browserState: (threadId?: string) => {
    const query = new URLSearchParams();
    if (threadId) query.set("threadId", threadId);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<BrowserStateResponse>(`/api/browser/state${suffix}`);
  },
  takeoverBrowser: (body: { threadId?: string; runId?: string } = {}) =>
    request<BrowserTakeoverResponse>("/api/browser/takeover", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  releaseBrowser: (body: { threadId?: string; runId?: string } = {}) =>
    request<BrowserReleaseResponse>("/api/browser/release", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  clearBrowserCookies: () =>
    request<BrowserClearCookiesResponse>("/api/browser/clear-cookies", {
      method: "POST",
    }),
  browserThumbnailUrl: (runId?: string, nonce?: number) => {
    const query = new URLSearchParams();
    if (runId) query.set("runId", runId);
    if (nonce !== undefined) query.set("t", String(nonce));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return `/api/browser/thumbnail${suffix}`;
  },
  websiteCredentials: () =>
    request<WebsiteCredentialListResponse>("/api/credentials"),
  createWebsiteCredential: (body: WebsiteCredentialCreateRequest) =>
    request<WebsiteCredentialResponse>("/api/credentials", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateWebsiteCredential: (
    credentialId: string,
    body: WebsiteCredentialUpdateRequest,
  ) =>
    request<WebsiteCredentialResponse>(
      `/api/credentials/${encodeURIComponent(credentialId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deleteWebsiteCredential: (credentialId: string) =>
    request<void>(`/api/credentials/${encodeURIComponent(credentialId)}`, {
      method: "DELETE",
    }),
  revealWebsiteCredential: (credentialId: string) =>
    request<WebsiteCredentialRevealResponse>(
      `/api/credentials/${encodeURIComponent(credentialId)}/reveal`,
      { method: "POST" },
    ),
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
  approvals: (params: { status?: ApprovalStatus | ApprovalHistoryFilter; threadId?: string; runId?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.threadId) query.set("threadId", params.threadId);
    if (params.runId) query.set("runId", params.runId);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ApprovalListResponse>(`/api/approvals${suffix}`);
  },
  decideApproval: (approvalId: string, body: ApprovalDecisionRequest) =>
    request<ApprovalResponse>(
      `/api/approvals/${encodeURIComponent(approvalId)}/decision`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  revokeApproval: (approvalId: string) =>
    request<ApprovalRevokeResponse>(
      `/api/approvals/${encodeURIComponent(approvalId)}/revoke`,
      { method: "POST" },
    ),
  sentinelPolicies: () =>
    request<PolicyListResponse>("/api/sentinel/policies"),
  passthroughDomains: () =>
    request<PassthroughDomainListResponse>("/api/sentinel/passthrough"),
  createPassthroughDomain: (body: PassthroughDomainCreateRequest) =>
    request<PassthroughDomainResponse>("/api/sentinel/passthrough", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deletePassthroughDomain: (passthroughId: string) =>
    request<void>(
      `/api/sentinel/passthrough/${encodeURIComponent(passthroughId)}`,
      { method: "DELETE" },
    ),
  standInTokens: () =>
    request<StandInTokenListResponse>("/api/sentinel/standin-tokens"),
  createStandInToken: (body: StandInTokenCreateRequest) =>
    request<StandInTokenResponse>("/api/sentinel/standin-tokens", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteStandInToken: (tokenId: string) =>
    request<void>(
      `/api/sentinel/standin-tokens/${encodeURIComponent(tokenId)}`,
      { method: "DELETE" },
    ),
  createPolicy: (body: PolicyCreateRequest) =>
    request<PolicyResponse>("/api/sentinel/policies", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updatePolicy: (policyId: string, body: PolicyUpdateRequest) =>
    request<PolicyResponse>(
      `/api/sentinel/policies/${encodeURIComponent(policyId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deletePolicy: (policyId: string) =>
    request<void>(`/api/sentinel/policies/${encodeURIComponent(policyId)}`, {
      method: "DELETE",
    }),
  reorderPolicies: (ids: string[]) =>
    request<PolicyListResponse>("/api/sentinel/policies/reorder", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  memories: (params: { category?: string; q?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.category) query.set("category", params.category);
    if (params.q) query.set("q", params.q);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<MemoryListResponse>(`/api/memories${suffix}`);
  },
  createMemory: (body: MemoryCreateRequest) =>
    request<MemoryResponse>("/api/memories", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateMemory: (memoryId: number, body: MemoryUpdateRequest) =>
    request<MemoryResponse>(`/api/memories/${memoryId}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteMemory: (memoryId: number) =>
    request<void>(`/api/memories/${memoryId}`, { method: "DELETE" }),
  exportMemoryMarkdown: async (): Promise<string> => {
    let response: Response;
    try {
      response = await fetch("/api/memories/export", {
        credentials: "same-origin",
        headers: { accept: "text/markdown" },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        `Cannot reach Control Plane (${detail})`,
      );
    }
    if (!response.ok) {
      const text = await response.text();
      let message = `Request failed with HTTP ${response.status}`;
      try {
        const body = JSON.parse(text) as Partial<ApiErrorBody>;
        if (body.error?.message) message = body.error.message;
      } catch {
        // Keep the fallback message.
      }
      throw new ApiError(response.status, "UNKNOWN_ERROR", message);
    }
    return await response.text();
  },
  importMemoryMarkdown: (body: MemoryImportRequest) =>
    request<MemoryImportResponse>("/api/memories/import", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  memorySettings: () =>
    request<MemorySettingsResponse>("/api/settings/memory"),
  updateMemorySettings: (body: MemorySettingsUpdateRequest) =>
    request<MemorySettingsResponse>("/api/settings/memory", {
      method: "PUT",
      body: JSON.stringify(body),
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
  routines: () => request<RoutineListResponse>("/api/routines"),
  routine: (routineId: string) =>
    request<RoutineResponse>(`/api/routines/${encodeURIComponent(routineId)}`),
  createRoutine: (body: RoutineCreateRequest) =>
    request<RoutineResponse>("/api/routines", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateRoutine: (routineId: string, body: RoutineUpdateRequest) =>
    request<RoutineResponse>(`/api/routines/${encodeURIComponent(routineId)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteRoutine: (routineId: string) =>
    request<void>(`/api/routines/${encodeURIComponent(routineId)}`, {
      method: "DELETE",
    }),
  enableRoutine: (routineId: string) =>
    request<RoutineResponse>(
      `/api/routines/${encodeURIComponent(routineId)}/enable`,
      { method: "POST" },
    ),
  pauseRoutine: (routineId: string) =>
    request<RoutineResponse>(
      `/api/routines/${encodeURIComponent(routineId)}/pause`,
      { method: "POST" },
    ),
  runRoutineNow: (routineId: string) =>
    request<RoutineRunResponse>(
      `/api/routines/${encodeURIComponent(routineId)}/run`,
      { method: "POST" },
    ),
  notificationSettings: () =>
    request<NotificationSettingsResponse>("/api/notifications/settings"),
  updateNotificationSettings: (body: NotificationSettingsUpdateRequest) =>
    request<NotificationSettingsResponse>("/api/notifications/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  vapidPublicKey: () =>
    request<VapidPublicKeyResponse>("/api/notifications/vapid-public-key"),
  pushSubscriptions: () =>
    request<PushSubscriptionListResponse>("/api/notifications/subscriptions"),
  subscribePush: (body: PushSubscriptionRequest) =>
    request<PushSubscriptionResponse>("/api/notifications/subscriptions", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  unsubscribePushById: (id: string) =>
    request<void>(
      `/api/notifications/subscriptions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  unsubscribePushByEndpoint: (endpoint: string) =>
    request<void>("/api/notifications/subscriptions/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    }),
  testPush: (subscriptionId?: string) =>
    request<NotificationTestResponse>("/api/notifications/test-push", {
      method: "POST",
      body: JSON.stringify(subscriptionId ? { subscriptionId } : {}),
    }),
  webhooks: () =>
    request<WebhookListResponse>("/api/notifications/webhooks"),
  createWebhook: (body: WebhookCreateRequest) =>
    request<WebhookResponse>("/api/notifications/webhooks", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateWebhook: (webhookId: string, body: WebhookUpdateRequest) =>
    request<WebhookResponse>(
      `/api/notifications/webhooks/${encodeURIComponent(webhookId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deleteWebhook: (webhookId: string) =>
    request<void>(
      `/api/notifications/webhooks/${encodeURIComponent(webhookId)}`,
      { method: "DELETE" },
    ),
  testWebhook: (webhookId: string) =>
    request<WebhookTestResponse>(
      `/api/notifications/webhooks/${encodeURIComponent(webhookId)}/test`,
      { method: "POST" },
    ),
  connectors: () => request<ConnectorListResponse>("/api/connectors"),
  gmailInbox: (limit = 10) =>
    request<GmailInboxResponse>(`/api/connectors/gmail/inbox?limit=${limit}`),
  saveGoogleCredentials: (body: GoogleCredentialsRequest) =>
    request<ConnectorResponse>("/api/connectors/google/credentials", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  disconnectGoogle: () =>
    request<ConnectorResponse>("/api/connectors/google", {
      method: "DELETE",
    }),
  updateConnectorPermissions: (body: ConnectorPermissionsUpdateRequest) =>
    request<ConnectorPermissionsResponse>("/api/connectors/google/permissions", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  notificationLogs: (params: {
    channel?: string;
    event?: string;
    status?: string;
    limit?: number;
  } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<NotificationLogListResponse>(
      `/api/notifications/logs${suffix}`,
    );
  },
  mcpServers: () =>
    request<McpServerListResponse>("/api/connectors/mcp"),
  createMcpServer: (body: McpServerCreateRequest) =>
    request<McpServerResponse>("/api/connectors/mcp", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateMcpServer: (serverId: string, body: McpServerUpdateRequest) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deleteMcpServer: (serverId: string) =>
    request<void>(`/api/connectors/mcp/${encodeURIComponent(serverId)}`, {
      method: "DELETE",
    }),
  testMcpServer: (serverId: string) =>
    request<McpServerTestResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/test`,
      { method: "POST" },
    ),
  enableMcpServer: (serverId: string) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/enable`,
      { method: "POST" },
    ),
  disableMcpServer: (serverId: string) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/disable`,
      { method: "POST" },
    ),
  refreshMcpServer: (serverId: string) =>
    request<McpServerResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/refresh`,
      { method: "POST" },
    ),
  updateMcpToolPolicy: (
    serverId: string,
    toolRef: string,
    effect: "allow" | "ask" | "deny",
  ) =>
    request<McpToolPolicyResponse>(
      `/api/connectors/mcp/${encodeURIComponent(serverId)}/tools/${encodeURIComponent(toolRef)}/policy`,
      {
        method: "PUT",
        body: JSON.stringify({ effect }),
      },
    ),
  sentinelAudit: (filters: {
    from?: string;
    to?: string;
    runId?: string;
    target?: string;
    decision?: string;
    limit?: number;
    offset?: number;
  } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AuditLogListResponse>(`/api/sentinel/audit${suffix}`);
  },
};
