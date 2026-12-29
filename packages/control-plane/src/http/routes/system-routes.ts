import type { Hono } from "hono";
import {
  SERVICE_NAMES,
  type ActiveRunSummary,
  type SandboxReachability,
  type SystemActivityResponse,
  type SystemOverviewResponse,
} from "@muse/shared";
import type { AssistantService } from "../../assistant/service.js";
import type { AuthService } from "../../auth/service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { SandboxClientLike } from "../../sandbox/client.js";
import type { SentinelService } from "../../sentinel/service.js";
import { buildAssistantStatus } from "../assistant-status.js";
import type { MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface SystemRouteDeps {
  version: string;
  assistant: AssistantService;
  auth: AuthService;
  chat: ChatOrchestrator;
  sentinel: SentinelService;
  sandboxClient: SandboxClientLike;
}

export function registerSystemRoutes(
  app: Hono<MuseAppEnv>,
  deps: SystemRouteDeps,
): void {
  const { version, assistant, auth, chat, sentinel, sandboxClient } = deps;
  registerNoStorePaths(app, ["/api/system/*"]);
  app.get("/api/system/overview", async (c) => {
    const owner = c.get("owner");
    let sandbox: SandboxReachability;
    if (!sandboxClient.isConfigured()) {
      sandbox = { status: "not_configured" };
    } else {
      const outcome = await sandboxClient.health();
      sandbox = outcome.ok
        ? {
            status: "online",
            version: outcome.health.version,
            latencyMs: outcome.latencyMs,
          }
        : { status: "unreachable", detail: outcome.detail };
    }

    const assistantStatus = buildAssistantStatus({ assistant, chat, sentinel });
    const body: SystemOverviewResponse = {
      service: SERVICE_NAMES.controlPlane,
      version,
      owner: auth.toProfile(owner),
      vault: { unlocked: true, algorithm: "aes-256-gcm" },
      sandbox,
      assistant: {
        status: assistantStatus.status,
        profile: assistantStatus.profile,
      },
    };
    return c.json(body, 200);
  });

  app.get("/api/system/activity", (c) => {
    const pending = sentinel.listApprovals({ status: "pending" });
    const activeRuns: ActiveRunSummary[] = chat.listActiveRunSummaries();
    const body: SystemActivityResponse = {
      pendingApprovals: pending.length,
      activeRuns,
    };
    return c.json(body, 200);
  });
}
