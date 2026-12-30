import { z } from "zod";
import { POLICY_EFFECTS, type PolicyEffect } from "./sentinel.js";

export const MCP_TRANSPORTS = ["http", "sse", "stdio"] as const;
export type McpTransportKind = (typeof MCP_TRANSPORTS)[number];

export const MCP_MANAGED_POLICY_DESCRIPTION = "Auto-managed by MCP Connector";

export const MCP_SERVER_STATUSES = [
  "connected",
  "disconnected",
  "error",
  "starting",
] as const;
export type McpServerStatus = (typeof MCP_SERVER_STATUSES)[number];

const mcpUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(2_048, "URL is too long")
  .refine(
    (value) => /^https?:\/\/\S+$/i.test(value),
    "URL must use http or https",
  );

const mcpCommandSchema = z
  .string()
  .trim()
  .min(1, "Command is required")
  .max(500, "Command is too long");

const mcpArgsSchema = z
  .array(z.string().max(4_000, "Argument is too long"))
  .max(100, "Too many arguments");

const secretRecordSchema = z.record(
  z.string().trim().min(1).max(200),
  z.string().max(8_000),
);

export const mcpServerCreateRequestSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    transport: z.enum(MCP_TRANSPORTS),
    url: mcpUrlSchema.nullable().optional(),
    command: mcpCommandSchema.nullable().optional(),
    args: mcpArgsSchema.optional(),
    headers: secretRecordSchema.optional(),
    env: secretRecordSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.transport === "http" || value.transport === "sse") {
      if (!value.url) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["url"],
          message: "Remote MCP servers require an HTTP or HTTPS URL",
        });
      }
    }
    if (value.transport === "stdio" && !value.command) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["command"],
        message: "Local stdio MCP servers require a command",
      });
    }
  });

export type McpServerCreateRequest = z.infer<
  typeof mcpServerCreateRequestSchema
>;

export const mcpServerUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    transport: z.enum(MCP_TRANSPORTS).optional(),
    url: mcpUrlSchema.nullable().optional(),
    command: mcpCommandSchema.nullable().optional(),
    args: mcpArgsSchema.optional(),
    headers: secretRecordSchema.nullable().optional(),
    env: secretRecordSchema.nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), {
    message: "At least one MCP server field must be provided",
  });

export type McpServerUpdateRequest = z.infer<
  typeof mcpServerUpdateRequestSchema
>;

export const mcpToolPolicyUpdateRequestSchema = z.object({
  effect: z.enum(POLICY_EFFECTS),
});

export type McpToolPolicyUpdateRequest = z.infer<
  typeof mcpToolPolicyUpdateRequestSchema
>;

export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  [key: string]: unknown;
}

export interface McpToolDto {
  id: string;
  serverId: string;
  name: string;
  agentToolName: string;
  description: string | null;
  inputSchema: Record<string, unknown>;
  annotations: McpToolAnnotations | null;
  readOnly: boolean;
  defaultEffect: PolicyEffect;
  effect: PolicyEffect;
  policyId: string | null;
  isOverride: boolean;
  discoveredAt: string;
}

export interface McpServerDto {
  id: string;
  name: string;
  transport: McpTransportKind;
  url: string | null;
  command: string | null;
  args: string[];
  headerNames: string[];
  envNames: string[];
  enabled: boolean;
  status: McpServerStatus;
  lastError: string | null;
  serverName: string | null;
  serverVersion: string | null;
  protocolVersion: string | null;
  restartCount: number;
  createdAt: string;
  updatedAt: string;
  tools: McpToolDto[];
}

export interface McpServerListResponse {
  servers: McpServerDto[];
}

export interface McpServerResponse {
  server: McpServerDto;
}

export interface McpServerTestResponse {
  ok: boolean;
  server: McpServerDto;
  tools: McpToolDto[];
  error: string | null;
}

export interface McpToolPolicyResponse {
  server: McpServerDto;
  tool: McpToolDto;
}
