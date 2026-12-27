import type { Hono } from "hono";
import {
  assistantProfileUpdateRequestSchema,
  assistantSoulUpdateRequestSchema,
  type AssistantProfileResponse,
  type AssistantStatusResponse,
  type AssistantSoulResponse,
} from "@muse/shared";
import type { AssistantService } from "../../assistant/service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { SystemFilesService } from "../../system-files/service.js";
import {
  apiError,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";

export interface AssistantSettingsRouteDeps {
  assistant: AssistantService;
  systemFiles: SystemFilesService;
  chat: ChatOrchestrator;
  sentinel: SentinelService;
}

export function buildAssistantStatus(
  deps: Pick<AssistantSettingsRouteDeps, "assistant" | "chat" | "sentinel">,
): AssistantStatusResponse {
  return deps.assistant.getStatusResponse({
    activeRuns: deps.chat.listActiveRunSummaries(),
    pendingApprovals: deps.sentinel.listApprovals({ status: "pending" }).length,
  });
}

export function registerAssistantSettingsRoutes(
  app: Hono<MuseAppEnv>,
  deps: AssistantSettingsRouteDeps,
): void {
  const { assistant, systemFiles, chat, sentinel } = deps;
  app.get("/api/settings/assistant", (c) => {
    const body: AssistantProfileResponse = {
      profile: assistant.getProfile(),
    };
    return c.json(body, 200);
  });

  app.put("/api/settings/assistant", async (c) => {
    const parsed = await readValidatedBody(
      c,
      assistantProfileUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: AssistantProfileResponse = {
      profile: assistant.updateProfile(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/assistant/profile", (c) => {
    const body: AssistantProfileResponse = {
      profile: assistant.getProfile(),
    };
    return c.json(body, 200);
  });

  app.patch("/api/assistant/profile", async (c) => {
    const parsed = await readValidatedBody(
      c,
      assistantProfileUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: AssistantProfileResponse = {
      profile: assistant.updateProfile(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/assistant/status", (c) => {
    const body = buildAssistantStatus({ assistant, chat, sentinel });
    return c.json(body, 200);
  });

  app.get("/api/assistant/avatar", (c) => {
    const avatar = assistant.getAvatar();
    if (!avatar) {
      return apiError(c, 404, "AVATAR_NOT_FOUND", "No custom avatar is stored");
    }
    return c.body(new Uint8Array(avatar.bytes), 200, {
      "content-type": avatar.mimeType,
      "content-length": String(avatar.bytes.byteLength),
      "cache-control": "no-store",
    });
  });

  app.get("/api/assistant/soul", (c) => {
    const body: AssistantSoulResponse = assistant.getSoul();
    return c.json(body, 200);
  });

  app.put("/api/assistant/soul", async (c) => {
    const parsed = await readValidatedBody(c, assistantSoulUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: AssistantSoulResponse = assistant.updateSoul(
      parsed.data.soulMarkdown,
    );
    systemFiles.syncSoulFromAssistant();
    return c.json(body, 200);
  });
}
