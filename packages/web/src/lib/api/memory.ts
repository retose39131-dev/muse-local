import type {
  MemoryCreateRequest,
  MemoryImportRequest,
  MemoryImportResponse,
  MemoryListResponse,
  MemoryResponse,
  MemorySettingsResponse,
  MemorySettingsUpdateRequest,
  MemoryUpdateRequest,
} from "@muse/shared";
import { requestText, request } from "./http";

export const memoryApi = {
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
  exportMemoryMarkdown: () =>
    requestText("/api/memories/export", "text/markdown"),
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
};
