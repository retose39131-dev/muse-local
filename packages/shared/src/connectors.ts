import { z } from "zod";
import { POLICY_EFFECTS, type PolicyEffect } from "./sentinel.js";

export const GOOGLE_WORKSPACE_CONNECTOR_ID = "google" as const;

export const CONNECTOR_SERVICES = ["gmail", "calendar"] as const;
export type ConnectorServiceId = (typeof CONNECTOR_SERVICES)[number];

export const CONNECTOR_ACCESSES = ["read", "write"] as const;
export type ConnectorAccess = (typeof CONNECTOR_ACCESSES)[number];

export const CONNECTOR_CONNECTION_STATUSES = [
  "disconnected",
  "connected",
  "needs_reauth",
] as const;
export type ConnectorConnectionStatus =
  (typeof CONNECTOR_CONNECTION_STATUSES)[number];

export const googleCredentialsRequestSchema = z.object({
  clientId: z
    .string()
    .trim()
    .min(1, "Client ID is required")
    .max(500, "Client ID is too long"),
  clientSecret: z
    .string()
    .trim()
    .min(1, "Client secret is required")
    .max(1_000, "Client secret is too long"),
  redirectUri: z
    .union([z.string().trim().url("Redirect URI must be a valid URL").max(2_000), z.literal("")])
    .optional(),
});
export type GoogleCredentialsRequest = z.infer<
  typeof googleCredentialsRequestSchema
>;

const permissionUpdateShape = z
  .object({
    read: z.enum(POLICY_EFFECTS).optional(),
    write: z.enum(POLICY_EFFECTS).optional(),
  })
  .refine((value) => value.read !== undefined || value.write !== undefined, {
    message: "At least one access effect must be provided",
  });

export const connectorPermissionsUpdateRequestSchema = z
  .object({
    gmail: permissionUpdateShape.optional(),
    calendar: permissionUpdateShape.optional(),
  })
  .refine((value) => value.gmail !== undefined || value.calendar !== undefined, {
    message: "At least one Connector service permission must be provided",
  });
export type ConnectorPermissionsUpdateRequest = z.infer<
  typeof connectorPermissionsUpdateRequestSchema
>;

export interface ConnectorAccessPermissionDto {
  read: PolicyEffect;
  write: PolicyEffect;
}

export type ConnectorPermissionsDto = Record<
  ConnectorServiceId,
  ConnectorAccessPermissionDto
>;

export interface GoogleWorkspaceConnectorDto {
  id: typeof GOOGLE_WORKSPACE_CONNECTOR_ID;
  name: string;
  configured: boolean;
  connected: boolean;
  needsReauth: boolean;
  status: ConnectorConnectionStatus;
  clientIdMasked: string | null;
  redirectUri: string;
  accountEmail: string | null;
  scopes: string[];
  connectedAt: string | null;
  accessTokenExpiresAt: string | null;
  lastRefreshAt: string | null;
  lastError: string | null;
}

export interface ConnectorListResponse {
  connectors: GoogleWorkspaceConnectorDto[];
  permissions: ConnectorPermissionsDto;
}

export interface ConnectorResponse {
  connector: GoogleWorkspaceConnectorDto;
  permissions: ConnectorPermissionsDto;
}

export interface ConnectorPermissionsResponse {
  permissions: ConnectorPermissionsDto;
}

export interface GmailInboxMessageDto {
  id: string;
  threadId: string | null;
  sender: string;
  subject: string;
  snippet: string;
  date: string | null;
}

export interface GmailInboxResponse {
  connected: boolean;
  accountEmail: string | null;
  messages: GmailInboxMessageDto[];
}

export interface GmailMessageDetailDto {
  id: string;
  threadId: string | null;
  sender: string;
  to: string | null;
  cc: string | null;
  subject: string;
  snippet: string;
  body: string;
  date: string | null;
  redacted: boolean;
  redactionNotice: string | null;
}

export interface GmailMessageDetailResponse {
  message: GmailMessageDetailDto;
}

export interface CalendarAgendaEventDto {
  id: string;
  summary: string;
  description: string | null;
  location: string | null;
  start: string | null;
  end: string | null;
  htmlLink: string | null;
  status: string | null;
  attendees: string[];
  redacted: boolean;
  redactionNotice: string | null;
}

export interface CalendarAgendaResponse {
  connected: boolean;
  accountEmail: string | null;
  events: CalendarAgendaEventDto[];
}
