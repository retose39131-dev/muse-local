import { z } from "zod";

export const ASSISTANT_LOCALES = ["zh-CN", "en"] as const;
export type AssistantLocale = (typeof ASSISTANT_LOCALES)[number];

export const ASSISTANT_AVATAR_PRESETS = [
  "phoenix",
  "aurora",
  "ember",
  "orbit",
] as const;
export type AssistantAvatarPreset = (typeof ASSISTANT_AVATAR_PRESETS)[number];

export const ASSISTANT_STATUSES = ["connected", "warming", "working"] as const;
export type AssistantStatus = (typeof ASSISTANT_STATUSES)[number];

export const ASSISTANT_DEFAULT_NAME = "Phoenix";
export const ASSISTANT_DEFAULT_LOCALE: AssistantLocale = "zh-CN";
export const ASSISTANT_DEFAULT_AVATAR_PRESET: AssistantAvatarPreset = "phoenix";
export const MAX_ASSISTANT_NAME_LENGTH = 60;
export const MAX_ASSISTANT_AVATAR_BYTES = 2 * 1024 * 1024;
export const MAX_ASSISTANT_SOUL_LENGTH = 40_000;
export const MAX_ASSISTANT_AVATAR_DATA_URL_LENGTH =
  Math.ceil(MAX_ASSISTANT_AVATAR_BYTES / 3) * 4 + 128;

export const assistantProfileUpdateRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Assistant name is required")
      .max(MAX_ASSISTANT_NAME_LENGTH, "Assistant name is too long")
      .optional(),
    locale: z.enum(ASSISTANT_LOCALES).optional(),
    avatarPreset: z.enum(ASSISTANT_AVATAR_PRESETS).optional(),
    avatarDataUrl: z
      .string()
      .min(1, "Avatar image is required")
      .max(
        MAX_ASSISTANT_AVATAR_DATA_URL_LENGTH,
        "Avatar image is too large",
      )
      .regex(
        /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i,
        "Avatar must be a base64 PNG, JPEG, WebP or GIF data URL",
      )
      .optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.locale !== undefined ||
      value.avatarPreset !== undefined ||
      value.avatarDataUrl !== undefined,
    { message: "At least one profile field must be provided" },
  )
  .refine(
    (value) =>
      !(value.avatarPreset !== undefined && value.avatarDataUrl !== undefined),
    { message: "Provide either avatarPreset or avatarDataUrl, not both" },
  );

export type AssistantProfileUpdateRequest = z.infer<
  typeof assistantProfileUpdateRequestSchema
>;

export interface AssistantAvatarDto {
  kind: "preset" | "custom";
  preset: AssistantAvatarPreset | null;
  url: string | null;
}

export interface AssistantProfileDto {
  name: string;
  locale: AssistantLocale;
  avatar: AssistantAvatarDto;
  updatedAt: string;
}

export interface AssistantProfileResponse {
  profile: AssistantProfileDto;
}

export const assistantSoulUpdateRequestSchema = z.object({
  soulMarkdown: z
    .string()
    .max(MAX_ASSISTANT_SOUL_LENGTH, "SOUL markdown is too long"),
});

export type AssistantSoulUpdateRequest = z.infer<
  typeof assistantSoulUpdateRequestSchema
>;

export interface AssistantSoulResponse {
  soulMarkdown: string;
  updatedAt: string;
}

export interface AssistantStatusResponse {
  status: AssistantStatus;
  profile: AssistantProfileDto;
  activeRunCount: number;
  pendingApprovalCount: number;
  updatedAt: string;
}
