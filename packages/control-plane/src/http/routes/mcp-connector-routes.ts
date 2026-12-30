import type { Hono } from "hono";
import {
  mcpServerCreateRequestSchema,
  mcpServerUpdateRequestSchema,
  mcpToolPolicyUpdateRequestSchema,
  type McpServerListResponse,
  type McpServerResponse,
  type McpServerTestResponse,
  type McpToolPolicyResponse,
} from "@muse/shared";
import type { McpConnectorService } from "../../connectors/mcp/service.js";
import { readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface McpConnectorRouteDeps {
  mcp: McpConnectorService;
}

export function registerMcpConnectorRoutes(
  app: Hono<MuseAppEnv>,
  deps: McpConnectorRouteDeps,
): void {
  const { mcp } = deps;
  registerNoStorePaths(app, ["/api/connectors/mcp", "/api/connectors/mcp/*"]);
  app.get("/api/connectors/mcp", (c) => {
    const body: McpServerListResponse = { servers: mcp.listServers() };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp", async (c) => {
    const parsed = await readValidatedBody(c, mcpServerCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpServerResponse = {
      server: await mcp.createServer(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/connectors/mcp/:serverId", async (c) => {
    const parsed = await readValidatedBody(c, mcpServerUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpServerResponse = {
      server: await mcp.updateServer(c.req.param("serverId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/connectors/mcp/:serverId", async (c) => {
    await mcp.deleteServer(c.req.param("serverId"));
    return c.body(null, 204);
  });

  app.post("/api/connectors/mcp/:serverId/test", async (c) => {
    const body: McpServerTestResponse = await mcp.testServer(
      c.req.param("serverId"),
    );
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/enable", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.enableServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/disable", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.disableServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/refresh", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.refreshServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.put("/api/connectors/mcp/:serverId/policy", async (c) => {
    const parsed = await readValidatedBody(c, mcpToolPolicyUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpServerResponse = {
      server: await mcp.setServerPolicy(
        c.req.param("serverId"),
        parsed.data.effect,
      ),
    };
    return c.json(body, 200);
  });

  app.put("/api/connectors/mcp/:serverId/tools/:toolRef/policy", async (c) => {
    const parsed = await readValidatedBody(c, mcpToolPolicyUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpToolPolicyResponse = await mcp.setToolPolicy(
      c.req.param("serverId"),
      c.req.param("toolRef"),
      parsed.data.effect,
    );
    return c.json(body, 200);
  });
}
