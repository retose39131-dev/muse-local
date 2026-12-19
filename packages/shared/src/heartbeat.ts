import { z } from "zod";

export const DEFAULT_HEARTBEAT_INTERVAL_MINUTES = 30;
export const MIN_HEARTBEAT_INTERVAL_MINUTES = 1;
export const MAX_HEARTBEAT_INTERVAL_MINUTES = 24 * 60;

export const heartbeatSettingsUpdateRequestSchema = z
  .object({
    enabled: z.boolean().optional(),
    intervalMinutes: z
      .number()
      .int("Interval must be an integer")
      .min(MIN_HEARTBEAT_INTERVAL_MINUTES)
      .max(MAX_HEARTBEAT_INTERVAL_MINUTES)
      .optional(),
  })
  .refine(
    (value) => value.enabled !== undefined || value.intervalMinutes !== undefined,
    { message: "At least one Heartbeat setting must be provided" },
  );

export type HeartbeatSettingsUpdateRequest = z.infer<
  typeof heartbeatSettingsUpdateRequestSchema
>;

export interface HeartbeatSettingsDto {
  enabled: boolean;
  intervalMinutes: number;
  nextCheckAt: string | null;
  lastCheckedAt: string | null;
  updatedAt: string;
}

export type HeartbeatSettingsResponse = HeartbeatSettingsDto;
