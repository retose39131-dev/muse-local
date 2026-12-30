import type {
  ApprovalDecisionRequest,
  ApprovalDenyAllRequest,
  ApprovalDenyAllResponse,
  ApprovalListResponse,
  ApprovalResponse,
  ApprovalRevokeResponse,
  ApprovalHistoryFilter,
  ApprovalStatus,
  AuditLogListResponse,
  PolicyCreateRequest,
  PolicyListResponse,
  PolicyResponse,
  PolicyUpdateRequest,
  SentinelSimulateRequest,
  SentinelSimulateResponse,
  PassthroughDomainCreateRequest,
  PassthroughDomainListResponse,
  PassthroughDomainResponse,
  PassthroughDomainUpdateRequest,
  StandInTokenCreateRequest,
  StandInTokenListResponse,
  StandInTokenResponse,
} from "@muse/shared";
import { request, requestText } from "./http";

export type SentinelAuditExportFormat = "json" | "csv";

export interface SentinelAuditQuery {
  from?: string;
  to?: string;
  runId?: string;
  target?: string;
  decision?: string;
  source?: string;
  reasonCode?: string;
  limit?: number;
  offset?: number;
}

export function sentinelAuditExportUrl(
  filters: SentinelAuditQuery = {},
  format: SentinelAuditExportFormat = "json",
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    const normalized = typeof value === "string" ? value.trim() : String(value);
    if (normalized === "") continue;
    query.set(key, normalized);
  }
  query.set("format", format);
  return `/api/sentinel/audit/export?${query.toString()}`;
}

export function exportSentinelAudit(
  filters: SentinelAuditQuery = {},
  format: SentinelAuditExportFormat = "json",
): Promise<string> {
  return requestText(
    sentinelAuditExportUrl(filters, format),
    format === "csv" ? "text/csv" : "application/json",
  );
}

export function denyAllApprovals(
  body?: ApprovalDenyAllRequest,
): Promise<ApprovalDenyAllResponse> {
  return request<ApprovalDenyAllResponse>("/api/approvals/deny-all", {
    method: "POST",
    body: JSON.stringify(body ?? {}),
  });
}

export const sentinelApi = {
  approvals: (params: { status?: ApprovalStatus | ApprovalHistoryFilter; threadId?: string; runId?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.threadId) query.set("threadId", params.threadId);
    if (params.runId) query.set("runId", params.runId);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ApprovalListResponse>(`/api/approvals${suffix}`);
  },
  decideApproval: (approvalId: string, body: ApprovalDecisionRequest) =>
    request<ApprovalResponse>(
      `/api/approvals/${encodeURIComponent(approvalId)}/decision`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  revokeApproval: (approvalId: string) =>
    request<ApprovalRevokeResponse>(
      `/api/approvals/${encodeURIComponent(approvalId)}/revoke`,
      { method: "POST" },
    ),
  denyAllApprovals,
  sentinelPolicies: () =>
    request<PolicyListResponse>("/api/sentinel/policies"),
  passthroughDomains: () =>
    request<PassthroughDomainListResponse>("/api/sentinel/passthrough"),
  createPassthroughDomain: (body: PassthroughDomainCreateRequest) =>
    request<PassthroughDomainResponse>("/api/sentinel/passthrough", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updatePassthroughDomain: (
    passthroughId: string,
    body: PassthroughDomainUpdateRequest,
  ) =>
    request<PassthroughDomainResponse>(
      `/api/sentinel/passthrough/${encodeURIComponent(passthroughId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deletePassthroughDomain: (passthroughId: string) =>
    request<void>(
      `/api/sentinel/passthrough/${encodeURIComponent(passthroughId)}`,
      { method: "DELETE" },
    ),
  standInTokens: () =>
    request<StandInTokenListResponse>("/api/sentinel/standin-tokens"),
  createStandInToken: (body: StandInTokenCreateRequest) =>
    request<StandInTokenResponse>("/api/sentinel/standin-tokens", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteStandInToken: (tokenId: string) =>
    request<void>(
      `/api/sentinel/standin-tokens/${encodeURIComponent(tokenId)}`,
      { method: "DELETE" },
    ),
  createPolicy: (body: PolicyCreateRequest) =>
    request<PolicyResponse>("/api/sentinel/policies", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updatePolicy: (policyId: string, body: PolicyUpdateRequest) =>
    request<PolicyResponse>(
      `/api/sentinel/policies/${encodeURIComponent(policyId)}`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  deletePolicy: (policyId: string) =>
    request<void>(`/api/sentinel/policies/${encodeURIComponent(policyId)}`, {
      method: "DELETE",
    }),
  reorderPolicies: (ids: string[]) =>
    request<PolicyListResponse>("/api/sentinel/policies/reorder", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  simulateSentinelPolicy: (body: SentinelSimulateRequest) =>
    request<SentinelSimulateResponse>("/api/sentinel/simulate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  sentinelAudit: (filters: SentinelAuditQuery = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AuditLogListResponse>(`/api/sentinel/audit${suffix}`);
  },
  sentinelAuditExportUrl,
  exportSentinelAudit,
};
