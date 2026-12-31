import { z } from "zod";

interface WhatwgUrlLike {
  readonly protocol: string;
  readonly hostname: string;
}

declare const URL: new (input: string) => WhatwgUrlLike;

function isValidHttpDocsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export const API_ACCESS_PROVIDER_KINDS = [
  "api_key",
  "bearer_token",
  "basic_auth",
  "oauth_token",
  "custom_header",
] as const;
export type ApiAccessProviderKind = (typeof API_ACCESS_PROVIDER_KINDS)[number];

export const API_ACCESS_REQUEST_STATUSES = [
  "pending",
  "fulfilled",
  "rejected",
  "revoked",
] as const;
export type ApiAccessRequestStatus =
  (typeof API_ACCESS_REQUEST_STATUSES)[number];

export const apiAccessRequestCreateSchema = z.object({
  serviceName: z.string().trim().min(1).max(120),
  providerKind: z.enum(API_ACCESS_PROVIDER_KINDS).default("bearer_token"),
  allowedHosts: z.array(z.string().trim().min(1).max(255)).min(1).max(20),
  allowedMethods: z.array(z.string().trim().min(1).max(16)).max(12).optional(),
  headerName: z.string().trim().min(1).max(80).default("Authorization"),
  headerPrefix: z.string().max(40).nullable().optional(),
  description: z.string().trim().min(1).max(2_000),
  docsUrl: z
    .string()
    .trim()
    .max(2_048)
    .refine((value) => value.length === 0 || isValidHttpDocsUrl(value), {
      message: "docsUrl must use http:// or https://",
    })
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional(),
});

export type ApiAccessRequestCreateInput = z.infer<
  typeof apiAccessRequestCreateSchema
>;

export const apiAccessFulfillRequestSchema = z.object({
  secret: z
    .string()
    .min(1, "API secret is required")
    .max(8_192)
    .refine((value) => value.trim().length > 0, {
      message: "API secret cannot be blank",
    })
    .refine((value) => !/[\r\n\0]/.test(value), {
      message: "API secret must not contain CR, LF, or null bytes",
    }),
  allowedHosts: z.array(z.string().trim().min(1).max(255)).min(1).max(20).optional(),
  allowedMethods: z.array(z.string().trim().min(1).max(16)).max(12).nullable().optional(),
});

export type ApiAccessFulfillRequest = z.infer<
  typeof apiAccessFulfillRequestSchema
>;

export const apiAccessRejectRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export type ApiAccessRejectRequest = z.infer<
  typeof apiAccessRejectRequestSchema
>;

/** Safe API access request metadata; never includes the plaintext API secret. */
export interface ApiAccessRequestDto {
  id: string;
  threadId: string | null;
  runId: string | null;
  serviceName: string;
  providerKind: ApiAccessProviderKind;
  allowedHosts: string[];
  allowedMethods: string[] | null;
  headerName: string;
  headerPrefix: string | null;
  vaultScope: string;
  vaultName: string;
  description: string;
  docsUrl: string | null;
  status: ApiAccessRequestStatus;
  standInTokenId: string | null;
  tokenPrefix: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  fulfilledAt: string | null;
}

export interface ApiAccessRequestListResponse {
  requests: ApiAccessRequestDto[];
}

export interface ApiAccessRequestResponse {
  request: ApiAccessRequestDto;
}

export interface ApiAccessFulfillResponse {
  request: ApiAccessRequestDto;
  tokenPrefix: string;
  standInTokenId: string;
}

/** Returned to the Agent when checking access: only the proxy placeholder token, never the real secret. */
export interface ApiAccessCheckResponse {
  request: ApiAccessRequestDto;
  ready: boolean;
  standInToken: string | null;
  usageHint: string;
}
