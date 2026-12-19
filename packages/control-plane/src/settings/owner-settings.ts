import { eq } from "drizzle-orm";
import {
  DEFAULT_OWNER_TIMEZONE,
  isValidIanaTimeZone,
  type OwnerSettingsDto,
  type OwnerSettingsUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { ownerSettings } from "../db/schema.js";
import { AppError } from "../errors.js";

type OwnerSettingsRow = typeof ownerSettings.$inferSelect;

export interface OwnerSettingsServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
}

function toDto(row: OwnerSettingsRow): OwnerSettingsDto {
  return {
    timezone: row.timezone,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export class OwnerSettingsService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(options: OwnerSettingsServiceOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getRow(): OwnerSettingsRow {
    const existing = this.db
      .select()
      .from(ownerSettings)
      .where(eq(ownerSettings.id, 1))
      .get();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(ownerSettings)
      .values({
        id: 1,
        timezone: DEFAULT_OWNER_TIMEZONE,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const created = this.db
      .select()
      .from(ownerSettings)
      .where(eq(ownerSettings.id, 1))
      .get();
    if (!created) throw new Error("Unable to initialize Owner settings");
    return created;
  }

  getSettings(): OwnerSettingsDto {
    return toDto(this.getRow());
  }

  getTimezone(): string {
    return this.getRow().timezone;
  }

  updateSettings(request: OwnerSettingsUpdateRequest): OwnerSettingsDto {
    this.getRow();
    const timezone = request.timezone.trim();
    if (!isValidIanaTimeZone(timezone)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Invalid IANA timezone: ${request.timezone}`,
      );
    }
    this.db
      .update(ownerSettings)
      .set({ timezone, updatedAt: this.nowMs() })
      .where(eq(ownerSettings.id, 1))
      .run();
    return toDto(this.getRow());
  }
}
