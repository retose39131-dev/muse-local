import { z } from "zod";
import type { RunStatus } from "./chat.js";
import type { AssistantProfileDto, AssistantStatus } from "./assistant.js";

export * from "./auth.js";
export * from "./models.js";
export * from "./assistant.js";
export * from "./chat.js";
export * from "./realtime.js";
export * from "./sandbox.js";
export * from "./system-files.js";
export * from "./sentinel.js";
export * from "./memory.js";
export * from "./rich-cards.js";
export * from "./usage.js";
export * from "./browser.js";
export * from "./notifications.js";
export * from "./artifacts.js";
export * from "./spaces.js";
export * from "./routines.js";
export * from "./event-hooks.js";
export * from "./settings.js";
export * from "./timezone.js";
export * from "./heartbeat.js";
export * from "./connectors.js";
export * from "./mcp.js";
export * from "./activities.js";
export * from "./subagents.js";
export * from "./goals.js";
export * from "./feed.js";
export * from "./ideas.js";
export * from "./search.js";
export * from "./credentials.js";
export * from "./api-access.js";
export * from "./forget.js";
export * from "./self-improvement.js";
export * from "./tool-status.js";
export * from "./data-controls.js";

export const SERVICE_NAMES = {
  controlPlane: "muse-control",
  sandbox: "muse-sandbox",
} as const;

export const SESSION_COOKIE_NAME = "muse_session";
export const MIN_OWNER_PASSWORD_LENGTH = 8;
export const MAX_OWNER_PASSWORD_LENGTH = 200;

export const ownerPasswordSchema = z
  .string()
  .min(
    MIN_OWNER_PASSWORD_LENGTH,
    `Passphrase must be at least ${MIN_OWNER_PASSWORD_LENGTH} characters`,
  )
  .max(
    MAX_OWNER_PASSWORD_LENGTH,
    `Passphrase must be at most ${MAX_OWNER_PASSWORD_LENGTH} characters`,
  );

export const setupRequestSchema = z.object({
  password: ownerPasswordSchema,
});

export const loginRequestSchema = z.object({
  password: z
    .string()
    .min(1, "Passphrase is required")
    .max(MAX_OWNER_PASSWORD_LENGTH),
});

export type SetupRequest = z.infer<typeof setupRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AuthStatusResponse {
  setupRequired: boolean;
  authenticated: boolean;
}

export interface OwnerProfile {
  id: number;
  createdAt: string;
}

export interface SessionResponse {
  authenticated: true;
  owner: OwnerProfile;
}

const passkeyCredentialBaseSchema = z.object({
  id: z.string().min(1).max(2048),
  rawId: z.string().min(1).max(2048),
  type: z.literal("public-key"),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  authenticatorAttachment: z
    .enum(["platform", "cross-platform"])
    .optional(),
});

export const passkeyRegistrationResponseSchema =
  passkeyCredentialBaseSchema.extend({
    response: z
      .object({
        clientDataJSON: z.string().min(1),
        attestationObject: z.string().min(1),
        transports: z.array(z.string()).optional(),
      })
      .catchall(z.unknown()),
  });

export const passkeyAuthenticationResponseSchema =
  passkeyCredentialBaseSchema.extend({
    response: z
      .object({
        clientDataJSON: z.string().min(1),
        authenticatorData: z.string().min(1),
        signature: z.string().min(1),
        userHandle: z.string().nullable().optional(),
      })
      .catchall(z.unknown()),
  });

export const passkeyRegisterVerifyRequestSchema = z.object({
  flowId: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(60).optional(),
  response: passkeyRegistrationResponseSchema,
});

export const passkeyLoginVerifyRequestSchema = z.object({
  flowId: z.string().min(1).max(200),
  response: passkeyAuthenticationResponseSchema,
});

export const passkeyRenameRequestSchema = z.object({
  name: z.string().trim().min(1, "Passkey name is required").max(60),
});

export type PasskeyRegisterVerifyRequest = z.infer<
  typeof passkeyRegisterVerifyRequestSchema
>;
export type PasskeyLoginVerifyRequest = z.infer<
  typeof passkeyLoginVerifyRequestSchema
>;
export type PasskeyRenameRequest = z.infer<typeof passkeyRenameRequestSchema>;

export type PasskeyDeviceType = "singleDevice" | "multiDevice";

export interface PasskeyDto {
  id: string;
  name: string;
  transports: string[];
  deviceType: PasskeyDeviceType;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PasskeyListResponse {
  passkeys: PasskeyDto[];
}

export interface PasskeyResponse {
  passkey: PasskeyDto;
}

export interface PasskeyAvailabilityResponse {
  available: boolean;
  count: number;
}

export interface PasskeyOptionsResponse {
  flowId: string;
  options: Record<string, unknown>;
}

export const ACTIVITY_RUN_STATUSES: readonly RunStatus[] = [
  "queued",
  "running",
  "waiting_approval",
  "waiting_takeover",
];

export function isActiveRunStatus(status: RunStatus | string): boolean {
  return (ACTIVITY_RUN_STATUSES as readonly string[]).includes(status);
}

export interface ActiveRunSummary {
  threadId: string;
  runId: string;
  status: RunStatus;
  statusPhrase: string | null;
  createdAt: string;
}

export interface SystemActivityResponse {
  pendingApprovals: number;
  activeRuns: ActiveRunSummary[];
}

export const sandboxHealthSchema = z.object({
  status: z.literal("ok"),
  service: z.literal(SERVICE_NAMES.sandbox),
  version: z.string(),
});

export type SandboxHealthResponse = z.infer<typeof sandboxHealthSchema>;

export type SandboxReachability =
  | { status: "online"; version: string; latencyMs: number }
  | { status: "unreachable"; detail: string }
  | { status: "not_configured" };

export interface SystemOverviewResponse {
  service: typeof SERVICE_NAMES.controlPlane;
  version: string;
  owner: OwnerProfile;
  vault: {
    unlocked: boolean;
    algorithm: "aes-256-gcm";
  };
  sandbox: SandboxReachability;
  assistant: {
    status: AssistantStatus;
    profile: AssistantProfileDto;
  };
}
