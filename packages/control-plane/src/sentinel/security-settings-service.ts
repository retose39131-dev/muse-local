import { eq } from "drizzle-orm";
import {
  BROWSER_PERMISSION_DEFAULTS,
  BROWSER_PERMISSION_KEYS,
  type BrowserPermissionEffect,
  type BrowserPermissionMatrix,
  type BrowserPermissionsUpdateRequest,
  type PermissionPresetValue,
  type PermissionPresetsDto,
  type PermissionPresetsUpdateRequest,
  type PermissionsOverviewResponse,
  type PermissionsResetResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  browserPermissionSettings,
  connectorPermissionSettings,
  permissionPresetSettings,
  sentinelPolicies,
} from "../db/schema.js";
import {
  buildSecurityOverview,
  permissionEffect,
} from "./security-overview-builder.js";

const SINGLETON_ID = 1;

type BrowserPermissionRow = typeof browserPermissionSettings.$inferSelect;
type PermissionPresetRow = typeof permissionPresetSettings.$inferSelect;

function presetValue(raw: string | undefined): PermissionPresetValue {
  return raw === "always" ? "always" : "partial";
}

function matrixFromRow(row: BrowserPermissionRow | undefined): BrowserPermissionMatrix {
  if (!row) return { ...BROWSER_PERMISSION_DEFAULTS };
  return {
    visit: permissionEffect(row.visit),
    form: permissionEffect(row.form),
    download: permissionEffect(row.download),
    upload: permissionEffect(row.upload),
    credentials: permissionEffect(row.credentials),
  };
}

function presetsFromRow(row: PermissionPresetRow | undefined): PermissionPresetsDto {
  if (!row) return { connectorDefault: "partial", networkDefault: "partial" };
  return {
    connectorDefault: presetValue(row.connectorDefault),
    networkDefault: presetValue(row.networkDefault),
  };
}

export class SecuritySettingsService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(options: { db: MuseDatabase; clock?: () => Date }) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private currentPermissionRow(): BrowserPermissionRow | undefined {
    return this.db
      .select()
      .from(browserPermissionSettings)
      .where(eq(browserPermissionSettings.id, SINGLETON_ID))
      .get();
  }

  private currentPresetRow(): PermissionPresetRow | undefined {
    return this.db
      .select()
      .from(permissionPresetSettings)
      .where(eq(permissionPresetSettings.id, SINGLETON_ID))
      .get();
  }

  getBrowserPermissions(): BrowserPermissionMatrix {
    return matrixFromRow(this.currentPermissionRow());
  }

  updateBrowserPermissions(
    input: BrowserPermissionsUpdateRequest,
  ): BrowserPermissionMatrix {
    const current = this.getBrowserPermissions();
    const next: BrowserPermissionMatrix = { ...current };
    for (const key of BROWSER_PERMISSION_KEYS) {
      const value = input[key];
      if (value !== undefined) next[key] = value;
    }
    const now = this.nowMs();
    this.db
      .insert(browserPermissionSettings)
      .values({
        id: SINGLETON_ID,
        ...next,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: browserPermissionSettings.id,
        set: { ...next, updatedAt: now },
      })
      .run();
    return next;
  }

  resetBrowserPermissions(): BrowserPermissionMatrix {
    this.db
      .delete(browserPermissionSettings)
      .where(eq(browserPermissionSettings.id, SINGLETON_ID))
      .run();
    return { ...BROWSER_PERMISSION_DEFAULTS };
  }

  getPresets(): PermissionPresetsDto {
    return presetsFromRow(this.currentPresetRow());
  }

  updatePresets(input: PermissionPresetsUpdateRequest): PermissionPresetsDto {
    const current = this.getPresets();
    const next: PermissionPresetsDto = {
      connectorDefault: input.connectorDefault ?? current.connectorDefault,
      networkDefault: input.networkDefault ?? current.networkDefault,
    };
    const now = this.nowMs();
    this.db
      .insert(permissionPresetSettings)
      .values({
        id: SINGLETON_ID,
        ...next,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: permissionPresetSettings.id,
        set: { ...next, updatedAt: now },
      })
      .run();
    return next;
  }

  resetPresets(): PermissionPresetsDto {
    this.db
      .delete(permissionPresetSettings)
      .where(eq(permissionPresetSettings.id, SINGLETON_ID))
      .run();
    return { connectorDefault: "partial", networkDefault: "partial" };
  }

  browserPermissionFor(permission: string): BrowserPermissionEffect | null {
    const key = BROWSER_PERMISSION_KEYS.find((item) => item === permission);
    if (!key) return null;
    return this.getBrowserPermissions()[key];
  }

  getOverview(): PermissionsOverviewResponse {
    return buildSecurityOverview({
      db: this.db,
      permissions: this.getBrowserPermissions(),
      presets: this.getPresets(),
    });
  }

  resetDefaults(): PermissionsResetResponse {
    const removedPolicies = this.db.delete(sentinelPolicies).run().changes;
    this.db.delete(connectorPermissionSettings).run();
    this.db
      .delete(browserPermissionSettings)
      .where(eq(browserPermissionSettings.id, SINGLETON_ID))
      .run();
    this.db
      .delete(permissionPresetSettings)
      .where(eq(permissionPresetSettings.id, SINGLETON_ID))
      .run();
    return {
      permissions: { ...BROWSER_PERMISSION_DEFAULTS },
      presets: { connectorDefault: "partial", networkDefault: "partial" },
      policiesRemoved: removedPolicies,
    };
  }
}
