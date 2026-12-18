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
  const [remember, setRemember] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const runDecision = async (request: ApprovalDecisionRequest) => {
    setLocalError(null);
    const ok = await onDecide(approval.id, request);
    if (ok) setMode("idle");
    return ok;
  };

  const handleApprove = () => {
    void runDecision({ action: "approve", remember });
  };

  const handleApproveAlways = () => {
    void runDecision({ action: "approve", remember: true });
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
      remember,
    });
  };

  const handleDenySubmit = () => {
    const trimmed = feedback.trim();
    if (!trimmed) {
      setLocalError(t("Tell Muse why you are denying this action."));
      return;
    }
    void runDecision({ action: "deny", feedback: trimmed });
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
    remember,
    setRemember,
    localError,
    setLocalError,
    handleApprove,
    handleApproveAlways,
    handleEditSubmit,
    handleDenySubmit,
    effectiveParams,
    editParams,
    editString,
    updateEditParam,
    isEmailEdit,
    isCalendarEdit,
    isPending,
  };
}
