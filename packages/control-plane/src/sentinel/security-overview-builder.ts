import { asc } from "drizzle-orm";
import type {
  BrowserPermissionMatrix,
  PermissionOverviewGroup,
  PermissionPresetsDto,
  PermissionsOverviewResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  artifacts,
  connectorConnections,
  connectorMcpServers,
  connectorMcpTools,
  connectorPermissionSettings,
  routines,
  sentinelPassthroughDomains,
  sentinelPolicies,
} from "../db/schema.js";
import { buildConnectorOverviewItems } from "./security-overview-connectors.js";
import {
  buildBrowserPermissionItems,
  buildDirectNetworkOverviewItems,
  buildPermissionPresetItems,
  buildPolicyOverviewSections,
  buildRoutineOverviewItems,
  buildSpaceOverviewItems,
  permissionEffect,
} from "./security-overview-helpers.js";

export { permissionEffect };

export interface SecurityOverviewInput {
  db: MuseDatabase;
  permissions: BrowserPermissionMatrix;
  presets: PermissionPresetsDto;
}

export function buildSecurityOverview(
  input: SecurityOverviewInput,
): PermissionsOverviewResponse {
  const { db, permissions, presets } = input;

  const browserItems = buildBrowserPermissionItems(permissions);
  const presetItems = buildPermissionPresetItems(presets);

  const overrides = db.select().from(connectorPermissionSettings).all();
  const connections = db.select().from(connectorConnections).all();
  const mcpTools = db.select().from(connectorMcpTools).all();
  const mcpServers = db
    .select()
    .from(connectorMcpServers)
    .orderBy(asc(connectorMcpServers.createdAt))
    .all();
  const policyRows = db
    .select()
    .from(sentinelPolicies)
    .orderBy(asc(sentinelPolicies.priority), asc(sentinelPolicies.createdAt))
    .all();

  const connectorItems = buildConnectorOverviewItems({
    presets,
    connections,
    overrides,
    mcpServers,
    mcpTools,
    policies: policyRows,
  });
  const { toolPolicyItems, websiteItems } =
    buildPolicyOverviewSections(policyRows);
  const spaceItems = buildSpaceOverviewItems(
    db.select().from(artifacts).orderBy(asc(artifacts.createdAt)).all(),
  );
  const routineItems = buildRoutineOverviewItems(
    db.select().from(routines).orderBy(asc(routines.createdAt)).all(),
  );
  const directNetworkItems = buildDirectNetworkOverviewItems(
    db
      .select()
      .from(sentinelPassthroughDomains)
      .orderBy(asc(sentinelPassthroughDomains.createdAt))
      .all(),
  );

  const groups: PermissionOverviewGroup[] = [
    { id: "browser_permissions", count: browserItems.length, items: browserItems },
    { id: "permission_presets", count: presetItems.length, items: presetItems },
    { id: "connectors", count: connectorItems.length, items: connectorItems },
    { id: "tool_policies", count: toolPolicyItems.length, items: toolPolicyItems },
    { id: "websites", count: websiteItems.length, items: websiteItems },
    { id: "spaces", count: spaceItems.length, items: spaceItems },
    { id: "routines", count: routineItems.length, items: routineItems },
    { id: "direct_network", count: directNetworkItems.length, items: directNetworkItems },
  ];
  return { groups };
}
