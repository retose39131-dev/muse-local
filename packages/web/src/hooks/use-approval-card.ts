import { useState } from "react";
import type { ApprovalDto, ApprovalDecisionRequest } from "@muse/shared";
import {
  formatApprovalParams,
  parseApprovalParamsText,
} from "../lib/approval-form";
import { useI18n } from "../lib/i18n";

export function useApprovalCard(
  approval: ApprovalDto,
  onDecide: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>,
) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"idle" | "edit" | "deny">("idle");
  const [editText, setEditText] = useState(() =>
    formatApprovalParams(approval.params),
  );
  const [feedback, setFeedback] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const runDecision = async (request: ApprovalDecisionRequest) => {
    setLocalError(null);
    const ok = await onDecide(approval.id, request);
    if (ok) setMode("idle");
    return ok;
  };

  const canAlwaysAllow = approval.canAlwaysAllow !== false;

  const handleApprove = () => {
    void runDecision({ action: "approve", scope: "once" });
  };

  const handleApproveTask = () => {
    void runDecision({ action: "approve", scope: "task" });
  };

  const handleApproveSite = () => {
    if (!approval.site) {
      setLocalError(t("This action has no website host to scope."));
      return;
    }
    void runDecision({ action: "approve", scope: "site" });
  };

  const handleApproveAlways = () => {
    if (!canAlwaysAllow) {
      setLocalError(t("Sensitive Write actions cannot be remembered as Always allow."));
      return;
    }
    void runDecision({ action: "approve", scope: "always" });
  };

  const handleEditSubmit = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(editText);
    } catch {
      setLocalError(t("Modified parameters must be valid JSON."));
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setLocalError(t("Modified parameters must be a JSON object."));
      return;
    }
    void runDecision({
      action: "edit_approve",
      params: parsed as Record<string, unknown>,
      scope: "once",
    });
  };

  const handleDenyNow = () => {
    void runDecision({ action: "deny" });
  };

  const handleDenySubmit = () => {
    const trimmed = feedback.trim();
    void runDecision(
      trimmed ? { action: "deny", feedback: trimmed } : { action: "deny" },
    );
  };

  const effectiveParams =
    approval.status === "edited" && approval.editedParams
      ? approval.editedParams
      : approval.params;

  const editParams = parseApprovalParamsText(editText);
  const editString = (key: string): string => {
    const value = editParams[key];
    return typeof value === "string" ? value : "";
  };
  const updateEditParam = (key: string, value: unknown) => {
    setEditText(
      formatApprovalParams({
        ...parseApprovalParamsText(editText),
        [key]: value,
      }),
    );
  };
  const isEmailEdit =
    approval.actionKind === "connector" &&
    approval.target === "gmail" &&
    (approval.method === "send_email" || approval.method === "create_draft");
  const isCalendarEdit =
    approval.actionKind === "connector" &&
    approval.target === "calendar" &&
    (approval.method === "create_event" || approval.method === "update_event");
  const isPending = approval.status === "pending";

  return {
    mode,
    setMode,
    editText,
    setEditText,
    feedback,
    setFeedback,
    localError,
    setLocalError,
    handleApprove,
    handleApproveTask,
    handleApproveSite,
    handleApproveAlways,
    handleEditSubmit,
    handleDenyNow,
    handleDenySubmit,
    effectiveParams,
    editParams,
    editString,
    updateEditParam,
    isEmailEdit,
    isCalendarEdit,
    isPending,
    canAlwaysAllow,
  };
}
