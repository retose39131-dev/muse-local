import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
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
  type AssistantProfileUpdateRequest,
} from "@muse/shared";
import type { assistantProfile } from "../db/schema.js";
import { AppError } from "../errors.js";

export type AssistantProfileRow = typeof assistantProfile.$inferSelect;

const AVATAR_DIR_NAME = "assistant";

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

function avatarDir(dataDir: string): string {
  return path.join(dataDir, AVATAR_DIR_NAME);
}

function avatarPath(dataDir: string, fileName: string): string {
  return path.join(avatarDir(dataDir), path.basename(fileName));
}

export function removeAvatarFile(
  dataDir: string,
  fileName: string | null,
): void {
  if (!fileName) return;
  const existingPath = avatarPath(dataDir, fileName);
  if (existsSync(existingPath)) {
    rmSync(existingPath, { force: true });
  }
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

export function prepareAssistantAvatarUpdate(
  dataDir: string,
  current: AssistantProfileRow,
  request: Pick<AssistantProfileUpdateRequest, "avatarDataUrl" | "avatarPreset">,
  nowMs: number,
): PreparedAssistantAvatarUpdate {
  const currentPreset = isAssistantAvatarPreset(current.avatarPreset)
    ? current.avatarPreset
    : ASSISTANT_DEFAULT_AVATAR_PRESET;

  if (request.avatarDataUrl !== undefined) {
    const decoded = decodeAvatarDataUrl(request.avatarDataUrl);
    const extension = ASSISTANT_AVATAR_MIME_EXTENSIONS[decoded.mimeType] ?? "png";
    mkdirSync(avatarDir(dataDir), { recursive: true });
    const fileName = `avatar-${nowMs}-${randomUUID().slice(0, 8)}.${extension}`;
    try {
      writeFileSync(avatarPath(dataDir, fileName), decoded.bytes);
    } catch (error) {
      try {
        removeAvatarFile(dataDir, fileName);
      } catch {
        // Best-effort cleanup of any partial file created before write failure.
      }
      throw error;
    }
    return {
      fields: {
        avatarKind: "custom",
        avatarPreset: currentPreset,
        avatarFile: fileName,
        avatarMimeType: decoded.mimeType,
      },
      createdFile: fileName,
      obsoleteFile:
        current.avatarFile && current.avatarFile !== fileName
          ? current.avatarFile
          : null,
    };
  }

  if (request.avatarPreset !== undefined) {
    if (!isAssistantAvatarPreset(request.avatarPreset)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Unsupported avatar preset: ${request.avatarPreset}`,
      );
    }
    return {
      fields: {
        avatarKind: "preset",
        avatarPreset: request.avatarPreset,
        avatarFile: null,
        avatarMimeType: null,
      },
      createdFile: null,
      obsoleteFile: current.avatarFile,
    };
  }

  return {
    fields: {
      avatarKind: current.avatarKind,
      avatarPreset: currentPreset,
      avatarFile: current.avatarFile,
      avatarMimeType: current.avatarMimeType,
    },
    createdFile: null,
    obsoleteFile: null,
  };
}

export function applyTransactionalAvatarUpdate<T>(
  dataDir: string,
  current: AssistantProfileRow,
  request: Pick<AssistantProfileUpdateRequest, "avatarDataUrl" | "avatarPreset">,
  nowMs: number,
  commit: (fields: AssistantAvatarFields) => T,
): T {
  const prepared = prepareAssistantAvatarUpdate(
    dataDir,
    current,
    request,
    nowMs,
  );
  let result: T;
  try {
    result = commit(prepared.fields);
  } catch (error) {
    if (prepared.createdFile) {
      try {
        removeAvatarFile(dataDir, prepared.createdFile);
      } catch {
        // Best-effort rollback so the original commit error propagates.
      }
    }
    throw error;
  }
  if (
    prepared.obsoleteFile &&
    prepared.obsoleteFile !== prepared.fields.avatarFile
  ) {
    try {
      removeAvatarFile(dataDir, prepared.obsoleteFile);
    } catch {
      // Best-effort post-commit cleanup.
    }
  }
  return result;
}

export function readStoredAssistantAvatar(
  dataDir: string,
  row: AssistantProfileRow,
): DecodedAvatar | null {
  if (row.avatarKind !== "custom" || !row.avatarFile) return null;
  const filePath = avatarPath(dataDir, row.avatarFile);
  if (!existsSync(filePath)) return null;
  const mimeType =
    row.avatarMimeType && row.avatarMimeType in ASSISTANT_AVATAR_MIME_EXTENSIONS
      ? row.avatarMimeType
      : "image/png";
  return { bytes: readFileSync(filePath), mimeType };
}
