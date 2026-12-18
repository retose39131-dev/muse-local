import { z } from "zod";
import type { SentinelAction } from "./policy.js";
import { normalizeHost } from "./host-match.js";

export const proxyClientSchema = z.enum(["browser", "script"]);

export const proxyApprovalParamsSchema = z
  .object({
    url: z.string().trim().url().max(4_096),
    method: z.string().trim().min(1).max(16),
    headers: z.record(z.string(), z.string()).optional().default({}),
    body: z.string().optional(),
    client: proxyClientSchema.optional(),
    passthrough: z.boolean().optional(),
  })
  .passthrough();

export type ProxyApprovalParams = z.infer<typeof proxyApprovalParamsSchema>;

export function buildProxyActionFromParams(
  rawParams: Record<string, unknown>,
): SentinelAction {
  const params = proxyApprovalParamsSchema.parse(rawParams);
  const url = new URL(params.url);
  return {
    kind: "http",
    target: normalizeHost(url.hostname),
    method: params.method.toUpperCase(),
    path: params.passthrough ? "/" : url.pathname,
    params: rawParams,
    client: params.client,
  };
}
