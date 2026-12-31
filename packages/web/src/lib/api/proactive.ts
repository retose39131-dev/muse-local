import type {
  FeedPostListResponse,
  FeedPostProvenanceResponse,
  FeedPostResponse,
  FeedPostUpdateRequest,
  FeedSettingsResponse,
  FeedSettingsUpdateRequest,
  GoalCreateRequest,
  GoalListResponse,
  GoalResponse,
  GoalUpdateRequest,
  IdeaGenerateRequest,
  IdeaGenerateResponse,
  IdeaListResponse,
  IdeaResponse,
  IdeaUpdateRequest,
  NotificationLogListResponse,
  NotificationSettingsResponse,
  NotificationSettingsUpdateRequest,
  NotificationTestResponse,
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
} from "@muse/shared";
import { eventHooksApi } from "./event-hooks";
import { request } from "./http";

export const proactiveApi = {
  ...eventHooksApi,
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
};
