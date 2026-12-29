import type {
  AssistantProfileResponse,
  AssistantProfileUpdateRequest,
  AssistantSoulResponse,
  AssistantSoulUpdateRequest,
  AssistantStatusResponse,
  AuthStatusResponse,
  RevokeOtherSessionsResponse,
  SessionListResponse,
  PasskeyAvailabilityResponse,
  PasskeyListResponse,
  PasskeyLoginVerifyRequest,
  PasskeyOptionsResponse,
  PasskeyRegisterVerifyRequest,
  PasskeyResponse,
  SessionResponse,
} from "@muse/shared";
import { request } from "./http";

export const authApi = {
  authStatus: () => request<AuthStatusResponse>("/api/auth/status"),
  me: () => request<SessionResponse>("/api/auth/me"),
  sessions: () => request<SessionListResponse>("/api/auth/sessions"),
  revokeSession: (sessionId: string) =>
    request<void>(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),
  revokeOtherSessions: () =>
    request<RevokeOtherSessionsResponse>("/api/auth/sessions", {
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
};
