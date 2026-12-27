import { and, eq } from "drizzle-orm";
import {
  CONNECTOR_ACCESSES,
  CONNECTOR_SERVICES,
  type ConnectorAccess,
  type ConnectorAccessPermissionDto,
  type ConnectorPermissionsDto,
  type ConnectorPermissionsUpdateRequest,
  type PolicyEffect,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { connectorPermissionSettings } from "../db/schema.js";

export function defaultConnectorPermission(
  access: ConnectorAccess,
): PolicyEffect {
  return access === "read" ? "allow" : "ask";
}

export function getConnectorAccessEffect(
  db: MuseDatabase,
  connector: string,
  access: ConnectorAccess,
): PolicyEffect | null {
  if (!(CONNECTOR_SERVICES as readonly string[]).includes(connector)) {
    return null;
  }
  const row = db
    .select()
    .from(connectorPermissionSettings)
    .where(
      and(
        eq(connectorPermissionSettings.connector, connector),
        eq(connectorPermissionSettings.access, access),
      ),
    )
    .get();
  return row ? (row.effect as PolicyEffect) : null;
}

export function getConnectorPermissions(
  db: MuseDatabase,
): ConnectorPermissionsDto {
  const rows = db.select().from(connectorPermissionSettings).all();
  const result = {} as ConnectorPermissionsDto;
  for (const service of CONNECTOR_SERVICES) {
    const permission = {} as ConnectorAccessPermissionDto;
    for (const access of CONNECTOR_ACCESSES) {
      const row = rows.find(
        (item) => item.connector === service && item.access === access,
      );
      permission[access] = row
        ? (row.effect as PolicyEffect)
        : defaultConnectorPermission(access);
    }
    result[service] = permission;
  }
  return result;
}

export function updateConnectorPermissions(
  db: MuseDatabase,
  input: ConnectorPermissionsUpdateRequest,
  now: number,
): ConnectorPermissionsDto {
  for (const service of CONNECTOR_SERVICES) {
    const patch = input[service];
    if (!patch) continue;
    for (const access of CONNECTOR_ACCESSES) {
      const effect = patch[access];
      if (!effect) continue;
      db.insert(connectorPermissionSettings)
        .values({
          connector: service,
          access,
          effect,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            connectorPermissionSettings.connector,
            connectorPermissionSettings.access,
          ],
          set: { effect, updatedAt: now },
        })
        .run();
    }
  }
  return getConnectorPermissions(db);
}
