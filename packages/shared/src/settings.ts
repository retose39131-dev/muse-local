import { z } from "zod";
import { isValidIanaTimeZone } from "./timezone.js";

export const DEFAULT_OWNER_TIMEZONE = "Asia/Shanghai";

export const ownerSettingsUpdateRequestSchema = z
  .object({
    timezone: z
      .string()
      .trim()
      .min(1, "Timezone is required")
      .max(100, "Timezone is too long")
      .refine(isValidIanaTimeZone, "Timezone must be a valid IANA timezone"),
  });

export type OwnerSettingsUpdateRequest = z.infer<
  typeof ownerSettingsUpdateRequestSchema
>;

export interface OwnerSettingsDto {
  timezone: string;
  updatedAt: string;
}

export type OwnerSettingsResponse = OwnerSettingsDto;
