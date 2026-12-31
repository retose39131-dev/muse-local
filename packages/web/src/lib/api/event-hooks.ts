import type {
  EventHookCheckResponse,
  EventHookCreateRequest,
  EventHookEventsResponse,
  EventHookListResponse,
  EventHookResponse,
  EventHookUpdateRequest,
} from "@muse/shared";
import { request } from "./http";

export const eventHooksApi = {
  eventHooks: () => request<EventHookListResponse>("/api/event-hooks"),
  eventHook: (hookId: string) =>
    request<EventHookResponse>(`/api/event-hooks/${encodeURIComponent(hookId)}`),
  createEventHook: (body: EventHookCreateRequest) =>
    request<EventHookResponse>("/api/event-hooks", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateEventHook: (hookId: string, body: EventHookUpdateRequest) =>
    request<EventHookResponse>(`/api/event-hooks/${encodeURIComponent(hookId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteEventHook: (hookId: string) =>
    request<void>(`/api/event-hooks/${encodeURIComponent(hookId)}`, {
      method: "DELETE",
    }),
  enableEventHook: (hookId: string) =>
    request<EventHookResponse>(
      `/api/event-hooks/${encodeURIComponent(hookId)}/enable`,
      { method: "POST" },
    ),
  pauseEventHook: (hookId: string) =>
    request<EventHookResponse>(
      `/api/event-hooks/${encodeURIComponent(hookId)}/pause`,
      { method: "POST" },
    ),
  checkEventHook: (hookId: string) =>
    request<EventHookCheckResponse>(
      `/api/event-hooks/${encodeURIComponent(hookId)}/check`,
      { method: "POST" },
    ),
  eventHookEvents: (hookId: string, limit = 20) =>
    request<EventHookEventsResponse>(
      `/api/event-hooks/${encodeURIComponent(hookId)}/events?limit=${limit}`,
    ),
};
