import type { ApprovalDto } from "@muse/shared";

export function isRevocableApproval(approval: ApprovalDto): boolean {
  return (
    (approval.decisionKind === "approved_always" ||
      approval.decisionKind === "approved_site") &&
    Boolean(approval.policyId) &&
    !approval.policyRevoked
  );
}
