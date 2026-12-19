import { z } from "zod";
import type { ThreadDto } from "./chat.js";
import type { MemoryDto, MemorySettingsResponse } from "./memory.js";
import type { GoalDto } from "./goals.js";
import type { IdeaDto } from "./ideas.js";
import type { FeedPostDto } from "./feed.js";
import type { RoutineDto } from "./routines.js";
import type { ArtifactDto } from "./artifacts.js";
import type { OwnerSettingsDto } from "./settings.js";
import type { AssistantProfileDto } from "./assistant.js";
import type { ModelSettingsResponse } from "./models.js";
import type { NotificationSettingsDto } from "./notifications.js";
import type { BrowserPermissionMatrix, PermissionPresetsDto } from "./browser.js";
import type { SearchSettingsResponse } from "./search.js";
import type { PolicyDto } from "./sentinel.js";

export const DATA_RESET_CONFIRMATIONS = ["RESET", "重置"] as const;

export const dataResetRequestSchema = z.object({
  confirmation: z.string().trim().min(1, "Confirmation is required").max(20),
});

export type DataResetRequest = z.infer<typeof dataResetRequestSchema>;

export interface ExportMessageDto {
  id: number;
  threadId: string;
  role: string;
  content: string;
  status: string;
  runId: string | null;
  toolCallId: string | null;
  toolName: string | null;
  toolCalls: string | null;
  inputTokens: number;
  outputTokens: number;
  options: string | null;
  selectedOption: string | null;
  replyToMessageId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportSystemFileDto {
  path: string;
  name: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportSettings {
  assistant: AssistantProfileDto;
  models: ModelSettingsResponse;
  owner: OwnerSettingsDto;
  memory: MemorySettingsResponse;
  notifications: NotificationSettingsDto;
  browserPermissions: BrowserPermissionMatrix;
  permissionPresets: PermissionPresetsDto;
  search: SearchSettingsResponse;
  policies: PolicyDto[];
  passthroughDomains: Array<{
    id: string;
    domain: string;
    description: string | null;
    enabled: boolean;
    createdAt: string;
    updatedAt: string;
  }>;
}

/**
 * Portable, secret-free snapshot of all Owner data. Vault secrets, password
 * hashes, OAuth tokens and website credential ciphertext are never included.
 */
export interface DataExportResponse {
  schemaVersion: 1;
  exportedAt: string;
  service: string;
  version: string;
  owner: { id: number; createdAt: string };
  threads: ThreadDto[];
  messages: ExportMessageDto[];
  memories: MemoryDto[];
  goals: GoalDto[];
  ideas: IdeaDto[];
  feed: FeedPostDto[];
  routines: RoutineDto[];
  artifacts: ArtifactDto[];
  systemFiles: ExportSystemFileDto[];
  settings: DataExportSettings;
}

export interface DataResetResponse {
  reset: true;
  resetAt: string;
  sandboxReset: boolean;
  preserved: {
    owner: true;
    masterKey: true;
  };
}

export interface OwnerSessionDto {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
  userAgent: string | null;
}

export interface SessionListResponse {
  sessions: OwnerSessionDto[];
}
