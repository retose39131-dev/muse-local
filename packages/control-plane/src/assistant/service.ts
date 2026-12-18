import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  ASSISTANT_AVATAR_PRESETS,
  ASSISTANT_DEFAULT_AVATAR_PRESET,
  ASSISTANT_DEFAULT_LOCALE,
  ASSISTANT_DEFAULT_NAME,
  ASSISTANT_LOCALES,
  MAX_ASSISTANT_AVATAR_BYTES,
  type AssistantAvatarDto,
  type AssistantAvatarPreset,
  type AssistantLocale,
  type AssistantProfileDto,
  type AssistantProfileUpdateRequest,
  type AssistantSoulResponse,
  type AssistantStatus,
  type AssistantStatusResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { assistantProfile } from "../db/schema.js";
import { AppError } from "../errors.js";

type AssistantProfileRow = typeof assistantProfile.$inferSelect;

const PROFILE_ID = 1;
const AVATAR_DIR_NAME = "assistant";
const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

function isLocale(value: string): value is AssistantLocale {
  return (ASSISTANT_LOCALES as readonly string[]).includes(value);
}

function isAvatarPreset(value: string): value is AssistantAvatarPreset {
  return (ASSISTANT_AVATAR_PRESETS as readonly string[]).includes(value);
}

interface DecodedAvatar {
  bytes: Buffer;
  mimeType: string;
}

function decodeAvatarDataUrl(dataUrl: string): DecodedAvatar {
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

export interface AssistantServiceOptions {
  db: MuseDatabase;
  dataDir: string;
  clock?: () => Date;
  /** Optionally start in the warming state until markReady() is called. */
  startWarming?: boolean;
}

export interface AssistantStatusInput {
  activeRuns: readonly { status: string }[];
  pendingApprovals: number;
}

export class AssistantService {
  private readonly db: MuseDatabase;
  private readonly dataDir: string;
  private readonly clock: () => Date;
  private warming: boolean;

  constructor(options: AssistantServiceOptions) {
    this.db = options.db;
    this.dataDir = options.dataDir;
    this.clock = options.clock ?? (() => new Date());
    this.warming = options.startWarming ?? true;
    this.getRow();
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private avatarDir(): string {
    return path.join(this.dataDir, AVATAR_DIR_NAME);
  }

  private avatarPath(fileName: string): string {
    return path.join(this.avatarDir(), path.basename(fileName));
  }

  private getRow(): AssistantProfileRow {
    const existing = this.db
      .select()
      .from(assistantProfile)
      .where(eq(assistantProfile.id, PROFILE_ID))
      .get();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(assistantProfile)
      .values({
        id: PROFILE_ID,
        name: ASSISTANT_DEFAULT_NAME,
        locale: ASSISTANT_DEFAULT_LOCALE,
        avatarKind: "preset",
        avatarPreset: ASSISTANT_DEFAULT_AVATAR_PRESET,
        avatarFile: null,
        avatarMimeType: null,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const created = this.db
      .select()
      .from(assistantProfile)
      .where(eq(assistantProfile.id, PROFILE_ID))
      .get();
    if (!created) throw new Error("Unable to initialize Assistant Profile");
    return created;
  }

  private avatarDto(row: AssistantProfileRow): AssistantAvatarDto {
    if (row.avatarKind === "custom" && row.avatarFile) {
      return {
        kind: "custom",
        preset: null,
        url: `/api/assistant/avatar?v=${row.updatedAt}`,
      };
    }
    return {
      kind: "preset",
      preset: isAvatarPreset(row.avatarPreset)
        ? row.avatarPreset
        : ASSISTANT_DEFAULT_AVATAR_PRESET,
      url: null,
    };
  }

  private toDto(row: AssistantProfileRow): AssistantProfileDto {
    return {
      name: row.name,
      locale: isLocale(row.locale) ? row.locale : ASSISTANT_DEFAULT_LOCALE,
      avatar: this.avatarDto(row),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  getProfile(): AssistantProfileDto {
    return this.toDto(this.getRow());
  }

  getSoulMarkdown(): string {
    return this.getRow().soulMarkdown ?? "";
  }

  getSoul(): AssistantSoulResponse {
    const row = this.getRow();
    return {
      soulMarkdown: row.soulMarkdown ?? "",
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  updateSoul(markdown: string): AssistantSoulResponse {
    const row = this.getRow();
    const now = this.nowMs();
    this.db
      .update(assistantProfile)
      .set({ soulMarkdown: markdown, updatedAt: now })
      .where(eq(assistantProfile.id, PROFILE_ID))
      .run();
    return {
      soulMarkdown: markdown,
      updatedAt: new Date(row.updatedAt > now ? row.updatedAt : now).toISOString(),
    };
  }

  updateProfile(
    request: AssistantProfileUpdateRequest,
  ): AssistantProfileDto {
    const current = this.getRow();
    const now = this.nowMs();
    const name =
      request.name !== undefined ? request.name.trim() : current.name;
    if (!name) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Assistant name is required",
      );
    }
    const locale =
      request.locale !== undefined && isLocale(request.locale)
        ? request.locale
        : current.locale;
    let avatarKind = current.avatarKind;
    let avatarPreset = isAvatarPreset(current.avatarPreset)
      ? current.avatarPreset
      : ASSISTANT_DEFAULT_AVATAR_PRESET;
    let avatarFile = current.avatarFile;
    let avatarMimeType = current.avatarMimeType;

    const removeCurrentAvatarFile = () => {
      if (!current.avatarFile) return;
      const existingPath = this.avatarPath(current.avatarFile);
      if (existsSync(existingPath)) {
        rmSync(existingPath, { force: true });
      }
    };

    if (request.avatarDataUrl !== undefined) {
      const decoded = decodeAvatarDataUrl(request.avatarDataUrl);
      const extension = MIME_EXTENSIONS[decoded.mimeType] ?? "png";
      mkdirSync(this.avatarDir(), { recursive: true });
      removeCurrentAvatarFile();
      const fileName = `avatar-${now}-${Math.random()
        .toString(36)
        .slice(2, 8)}.${extension}`;
      writeFileSync(this.avatarPath(fileName), decoded.bytes);
      avatarKind = "custom";
      avatarFile = fileName;
      avatarMimeType = decoded.mimeType;
    } else if (request.avatarPreset !== undefined) {
      if (!isAvatarPreset(request.avatarPreset)) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          `Unsupported avatar preset: ${request.avatarPreset}`,
        );
      }
      removeCurrentAvatarFile();
      avatarKind = "preset";
      avatarPreset = request.avatarPreset;
      avatarFile = null;
      avatarMimeType = null;
    }

    this.db
      .update(assistantProfile)
      .set({
        name,
        locale,
        avatarKind,
        avatarPreset,
        avatarFile,
        avatarMimeType,
        updatedAt: now,
      })
      .where(eq(assistantProfile.id, PROFILE_ID))
      .run();
    return this.getProfile();
  }

  getAvatar(): { bytes: Buffer; mimeType: string } | null {
    const row = this.getRow();
    if (row.avatarKind !== "custom" || !row.avatarFile) return null;
    const filePath = this.avatarPath(row.avatarFile);
    if (!existsSync(filePath)) return null;
    const mimeType =
      row.avatarMimeType && row.avatarMimeType in MIME_EXTENSIONS
        ? row.avatarMimeType
        : "image/png";
    return { bytes: readFileSync(filePath), mimeType };
  }

  markReady(): void {
    this.warming = false;
  }

  beginWarmup(): void {
    this.warming = true;
  }

  isWarming(): boolean {
    return this.warming;
  }

  computeStatus(input: AssistantStatusInput): AssistantStatus {
    if (this.warming) return "warming";
    if (input.activeRuns.length === 0) return "connected";
    const allQueued = input.activeRuns.every(
      (run) => run.status === "queued",
    );
    return allQueued ? "warming" : "working";
  }

  getStatusResponse(input: AssistantStatusInput): AssistantStatusResponse {
    return {
      status: this.computeStatus(input),
      profile: this.getProfile(),
      activeRunCount: input.activeRuns.length,
      pendingApprovalCount: input.pendingApprovals,
      updatedAt: this.clock().toISOString(),
    };
  }
}
