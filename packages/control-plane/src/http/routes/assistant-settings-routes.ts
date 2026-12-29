import type { Hono } from "hono";
import {
  assistantProfileUpdateRequestSchema,
  assistantSoulUpdateRequestSchema,
  type AssistantProfileResponse,
  type AssistantSoulResponse,
} from "@muse/shared";
import type { AssistantService } from "../../assistant/service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { SystemFilesService } from "../../system-files/service.js";
import { buildSafeDownloadHeaders } from "../content-headers.js";
import {
  apiError,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";
import { buildAssistantStatus } from "../assistant-status.js";

export interface AssistantSettingsRouteDeps {
  assistant: AssistantService;
  systemFiles: SystemFilesService;
  chat: ChatOrchestrator;
  sentinel: SentinelService;
}

export function registerAssistantSettingsRoutes(
  app: Hono<MuseAppEnv>,
  deps: AssistantSettingsRouteDeps,
): void {
  const { assistant, systemFiles, chat, sentinel } = deps;
  registerNoStorePaths(app, ["/api/settings/assistant", "/api/assistant/*"]);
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
      c.header("Cache-Control", "no-store");
      return apiError(c, 404, "AVATAR_NOT_FOUND", "No custom avatar is stored");
    }
    return c.body(
      new Uint8Array(avatar.bytes),
      200,
      buildSafeDownloadHeaders({
        fileName: "assistant-avatar",
        mimeType: avatar.mimeType,
        byteLength: avatar.bytes.byteLength,
      }),
    );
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
