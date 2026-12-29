import { eq } from "drizzle-orm";
import {
  ASSISTANT_DEFAULT_AVATAR_PRESET,
  ASSISTANT_DEFAULT_LOCALE,
  ASSISTANT_DEFAULT_NAME,
  type AssistantProfileDto,
  type AssistantProfileUpdateRequest,
  type AssistantSoulResponse,
  type AssistantStatus,
  type AssistantStatusResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { assistantProfile } from "../db/schema.js";
import {
  normalizeAssistantLocale,
  normalizeAssistantName,
  readStoredAssistantAvatar,
  resolveAssistantAvatarUpdate,
  toAssistantProfileDto,
  type AssistantProfileRow,
} from "./assistant-avatar.js";

const PROFILE_ID = 1;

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

  getProfile(): AssistantProfileDto {
    return toAssistantProfileDto(this.getRow());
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
    const name = normalizeAssistantName(request.name, current.name);
    const locale = normalizeAssistantLocale(request.locale, current.locale);
    const avatar = resolveAssistantAvatarUpdate(
      this.dataDir,
      current,
      request,
      now,
    );

    this.db
      .update(assistantProfile)
      .set({
        name,
        locale,
        ...avatar,
        updatedAt: now,
      })
      .where(eq(assistantProfile.id, PROFILE_ID))
      .run();
    return this.getProfile();
  }

  getAvatar(): { bytes: Buffer; mimeType: string } | null {
    return readStoredAssistantAvatar(this.dataDir, this.getRow());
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
