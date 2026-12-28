import type { Hono } from "hono";
import type { GoogleWorkspaceConnectorService } from "../../connectors/service.js";
import type { McpConnectorService } from "../../connectors/mcp/service.js";
import type { MuseAppEnv } from "../context.js";
import { registerGoogleConnectorRoutes } from "./google-connector-routes.js";
import { registerMcpConnectorRoutes } from "./mcp-connector-routes.js";

export interface ConnectorRouteDeps {
  connectors: GoogleWorkspaceConnectorService;
  mcp: McpConnectorService;
  clock?: () => Date;
}

export function registerConnectorRoutes(
  app: Hono<MuseAppEnv>,
  deps: ConnectorRouteDeps,
): void {
  registerGoogleConnectorRoutes(app, {
    connectors: deps.connectors,
    clock: deps.clock,
  });
  registerMcpConnectorRoutes(app, { mcp: deps.mcp });
}
