import {
  ASSISTANT_AVATAR_PRESETS,
  ASSISTANT_DEFAULT_AVATAR_PRESET,
  ASSISTANT_DEFAULT_LOCALE,
  ASSISTANT_LOCALES,
  MAX_ASSISTANT_AVATAR_BYTES,
  type AssistantAvatarDto,
  type AssistantAvatarPreset,
  type AssistantLocale,
  type AssistantProfileDto,
} from "@muse/shared";
import type { assistantProfile } from "../db/schema.js";
import { AppError } from "../errors.js";

export type AssistantProfileRow = typeof assistantProfile.$inferSelect;

export const ASSISTANT_AVATAR_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export interface DecodedAvatar {
  bytes: Buffer;
  mimeType: string;
}

export interface AssistantAvatarFields {
  avatarKind: string;
  avatarPreset: AssistantAvatarPreset;
  avatarFile: string | null;
  avatarMimeType: string | null;
}

export interface PreparedAssistantAvatarUpdate {
  fields: AssistantAvatarFields;
  createdFile: string | null;
  obsoleteFile: string | null;
}

export function isAssistantLocale(value: string): value is AssistantLocale {
  return (ASSISTANT_LOCALES as readonly string[]).includes(value);
}

export function isAssistantAvatarPreset(
  value: string,
): value is AssistantAvatarPreset {
  return (ASSISTANT_AVATAR_PRESETS as readonly string[]).includes(value);
}

export function decodeAvatarDataUrl(dataUrl: string): DecodedAvatar {
  const match = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([\s\S]+)$/i.exec(
    dataUrl,
  );
  if (!match) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Avatar must be a base64 PNG, JPEG, WebP or GIF data URL",
    );
  }
  const rawMime = (match[1] ?? "").toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const bytes = Buffer.from((match[2] ?? "").replace(/\s+/g, ""), "base64");
  if (bytes.length === 0) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Avatar image cannot be empty",
    );
  }
  if (bytes.length > MAX_ASSISTANT_AVATAR_BYTES) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Avatar image exceeds ${MAX_ASSISTANT_AVATAR_BYTES} bytes`,
    );
  }
  return { bytes, mimeType };
}

export function normalizeAssistantName(
  requestedName: string | undefined,
  currentName: string,
): string {
  const name = requestedName !== undefined ? requestedName.trim() : currentName;
  if (!name) {
    throw new AppError(400, "VALIDATION_ERROR", "Assistant name is required");
  }
  return name;
}

export function normalizeAssistantLocale(
  requestedLocale: string | undefined,
  currentLocale: string,
): string {
  return requestedLocale !== undefined && isAssistantLocale(requestedLocale)
    ? requestedLocale
    : currentLocale;
}

export function buildAssistantAvatarDto(
  row: AssistantProfileRow,
): AssistantAvatarDto {
  if (row.avatarKind === "custom" && row.avatarFile) {
    return {
      kind: "custom",
      preset: null,
      url: `/api/assistant/avatar?v=${row.updatedAt}`,
    };
  }
  return {
    kind: "preset",
    preset: isAssistantAvatarPreset(row.avatarPreset)
      ? row.avatarPreset
      : ASSISTANT_DEFAULT_AVATAR_PRESET,
    url: null,
  };
}

export function toAssistantProfileDto(
  row: AssistantProfileRow,
): AssistantProfileDto {
  return {
    name: row.name,
    locale: isAssistantLocale(row.locale)
      ? row.locale
      : ASSISTANT_DEFAULT_LOCALE,
    avatar: buildAssistantAvatarDto(row),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}
