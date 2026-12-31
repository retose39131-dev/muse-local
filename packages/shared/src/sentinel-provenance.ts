export const APPROVAL_SOURCE_KINDS = [
  "chat",
  "routine",
  "event_hook",
  "heartbeat",
] as const;

export type ApprovalSourceKind = (typeof APPROVAL_SOURCE_KINDS)[number];

export interface ApprovalProvenance {
  policyDomain?: string | null;
  sourceKind?: ApprovalSourceKind | null;
  sourceId?: string | null;
  sourceName?: string | null;
}
