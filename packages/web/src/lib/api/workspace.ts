import type {
  ArtifactListResponse,
  ArtifactMetadataUpdateRequest,
  ArtifactResponse,
  ArtifactKind,
  ChatWidgetListResponse,
  DataExportResponse,
  DataResetResponse,
  SandboxResetRequest,
  SandboxResetResponse,
  SandboxListDirectoryResult,
  SandboxReadFileResult,
  SpaceActionInvokeResponse,
  SpaceActionListResponse,
  SpaceStateResponse,
  SystemActivityResponse,
  SystemFileContentResponse,
  SystemFilesListResponse,
  SystemFileWriteRequest,
  SystemOverviewResponse,
} from "@muse/shared";
import { fetchWithError, requestText, request } from "./http";

export const workspaceApi = {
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
  systemFiles: (params?: { recursive?: boolean }) =>
    request<SystemFilesListResponse>(
      params?.recursive ? "/api/system-files?recursive=1" : "/api/system-files",
    ),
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
  updateArtifact: (artifactId: string, body: ArtifactMetadataUpdateRequest) =>
    request<ArtifactResponse>(
      `/api/artifacts/${encodeURIComponent(artifactId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  saveArtifactContent: (
    artifactId: string,
    body: { content: string; title?: string },
  ) =>
    request<ArtifactResponse>(
      `/api/artifacts/${encodeURIComponent(artifactId)}/content`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  recordArtifactOpen: (artifactId: string) =>
    request<ArtifactResponse>(
      `/api/artifacts/${encodeURIComponent(artifactId)}/open`,
      { method: "POST" },
    ),
  artifactContentUrl: (artifactId: string, download = false) =>
    `/api/artifacts/${encodeURIComponent(artifactId)}/content${download ? "?download=1" : ""}`,
  artifactText: (artifactId: string) =>
    requestText(
      `/api/artifacts/${encodeURIComponent(artifactId)}/content`,
      "text/plain, text/markdown, text/csv, */*",
    ),
  artifactState: (artifactId: string) =>
    request<SpaceStateResponse>(
      `/api/artifacts/${encodeURIComponent(artifactId)}/state`,
    ),
  saveArtifactState: (artifactId: string, state: Record<string, unknown>) =>
    request<SpaceStateResponse>(
      `/api/artifacts/${encodeURIComponent(artifactId)}/state`,
      {
        method: "PUT",
        body: JSON.stringify({ state }),
      },
    ),
  spaceActions: (artifactId: string) =>
    request<SpaceActionListResponse>(
      `/api/artifacts/${encodeURIComponent(artifactId)}/actions`,
    ),
  invokeSpaceAction: (
    artifactId: string,
    actionName: string,
    input?: Record<string, unknown>,
  ) =>
    request<SpaceActionInvokeResponse>(
      `/api/artifacts/${encodeURIComponent(artifactId)}/actions/${encodeURIComponent(actionName)}`,
      {
        method: "POST",
        body: JSON.stringify({ input: input ?? {}, caller: "space_ui" }),
      },
    ),
  threadWidgets: (threadId: string) =>
    request<ChatWidgetListResponse>(
      `/api/threads/${encodeURIComponent(threadId)}/widgets`,
    ),
  deleteWidget: (widgetId: string) =>
    request<void>(`/api/widgets/${encodeURIComponent(widgetId)}`, {
      method: "DELETE",
    }),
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
  systemOverview: () =>
    request<SystemOverviewResponse>("/api/system/overview"),
  systemActivity: () =>
    request<SystemActivityResponse>("/api/system/activity"),
};
