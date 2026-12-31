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
  ASSISTANT_DEFAULT_AVATAR_PRESET,
  type AssistantProfileUpdateRequest,
} from "@muse/shared";
import {
  ASSISTANT_AVATAR_MIME_EXTENSIONS,
  decodeAvatarDataUrl,
  isAssistantAvatarPreset,
  type AssistantAvatarFields,
  type AssistantProfileRow,
  type DecodedAvatar,
  type PreparedAssistantAvatarUpdate,
} from "./assistant-avatar-codec.js";
import { AppError } from "../errors.js";

export {
  ASSISTANT_AVATAR_MIME_EXTENSIONS,
  buildAssistantAvatarDto,
  decodeAvatarDataUrl,
  isAssistantAvatarPreset,
  isAssistantLocale,
  normalizeAssistantLocale,
  normalizeAssistantName,
  toAssistantProfileDto,
} from "./assistant-avatar-codec.js";
export type {
  AssistantAvatarFields,
  AssistantProfileRow,
  DecodedAvatar,
  PreparedAssistantAvatarUpdate,
} from "./assistant-avatar-codec.js";

const AVATAR_DIR_NAME = "assistant";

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
