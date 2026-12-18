import { useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Pencil,
  ShieldAlert,
  ShoppingCart,
  X,
} from "lucide-react";
import type { ApprovalDto, ApprovalDecisionRequest } from "@muse/shared";
import { useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

interface ApprovalCardProps {
  approval: ApprovalDto;
  pending: boolean;
  onDecide: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
}

function statusStyle(status: ApprovalDto["status"]): {
  label: string;
  className: string;
} {
  switch (status) {
    case "pending":
      return {
        label: "Pending approval",
        className:
          "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
      };
    case "approved":
      return {
        label: "Approved",
        className:
          "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
      };
    case "edited":
      return {
        label: "Edited & approved",
        className:
          "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
      };
    case "denied":
      return {
        label: "Denied",
        className:
          "border-red-200/80 bg-red-50 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
      };
    case "expired":
      return {
        label: "Expired",
        className:
          "border-zinc-200/80 bg-zinc-100 text-zinc-600 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-300",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        className:
          "border-zinc-200/80 bg-zinc-100 text-zinc-600 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-300",
      };
  }
}

function formatParams(params: Record<string, unknown>): string {
  return JSON.stringify(params, null, 2);
}

function parseParamsText(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // The JSON textarea surfaces validation errors on submit.
  }
  return {};
}

function toDateTimeLocalValue(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function fromDateTimeLocalValue(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function ApprovalCard({
  approval,
  pending,
  onDecide,
}: ApprovalCardProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"idle" | "edit" | "deny">("idle");
  const [editText, setEditText] = useState(() =>
    formatParams(approval.params),
  );
  const [feedback, setFeedback] = useState("");
  const [remember, setRemember] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const style = statusStyle(approval.status);
  const isPending = approval.status === "pending";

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

  const actionTitle =
    approval.target === "gmail"
      ? t("Send email with Muse")
      : approval.actionKind === "connector"
        ? t("Allow Muse to use {target}", { target: approval.target })
        : approval.actionKind === "http"
          ? t("Allow access to {target}", { target: approval.target })
          : t("Allow Muse to run this action");
  const ActionIcon =
    approval.method.includes("order") ||
    approval.method.includes("checkout") ||
    approval.method.includes("pay")
      ? ShoppingCart
      : ShieldAlert;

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

  const editParams = parseParamsText(editText);
  const editString = (key: string): string => {
    const value = editParams[key];
    return typeof value === "string" ? value : "";
  };
  const updateEditParam = (key: string, value: unknown) => {
    setEditText(formatParams({ ...parseParamsText(editText), [key]: value }));
  };
  const isEmailEdit =
    approval.actionKind === "connector" &&
    approval.target === "gmail" &&
    (approval.method === "send_email" || approval.method === "create_draft");
  const isCalendarEdit =
    approval.actionKind === "connector" &&
    approval.target === "calendar" &&
    (approval.method === "create_event" || approval.method === "update_event");

  return (
    <section
      data-testid="approval-card"
      data-approval-id={approval.id}
      data-status={approval.status}
      data-target={approval.target}
      className="animate-fade-up w-full max-w-[720px] rounded-3xl bg-white p-5 text-[#111827] shadow-[0_18px_50px_-30px_rgba(17,24,39,0.3)] ring-1 ring-black/[0.06] dark:bg-[#202022] dark:text-zinc-100 dark:ring-white/10"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F4F6] text-[#111827] dark:bg-white/10 dark:text-zinc-100">
          <ActionIcon className="h-[18px] w-[18px]" strokeWidth={1.9} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold leading-6 tracking-[-0.01em] text-[#111827] dark:text-zinc-100">
              {actionTitle}
            </h3>
            <span
              data-testid="approval-status"
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                style.className,
              )}
            >
              {t(style.label)}
            </span>
          </div>
          <p className="mt-1 text-[12.5px] leading-5 text-[#6B7280] dark:text-zinc-400">
            {t("Verify the details carefully before approving. Muse will pause until you decide.")}
          </p>
          <p className="mt-1 text-[11.5px] leading-5 text-[#6B7280] dark:text-zinc-400">
            <span className="font-medium">{t("Target:")}</span>{" "}
            <span className="font-mono" data-testid="approval-target">
              {approval.target}
            </span>{" "}
            · <span className="font-medium">{t("Action:")}</span>{" "}
            <span className="font-mono" data-testid="approval-method">
              {approval.actionKind}:{approval.method}
              {approval.path ?? ""}
            </span>
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-2xl bg-[#F3F4F6] p-3.5 dark:bg-white/[0.06]">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#9CA3AF]">
          {t("Action details")}
        </p>
        <pre
          data-testid="approval-params"
          className="muse-scrollbar mt-1.5 max-h-52 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-5 text-zinc-700 dark:text-zinc-200"
        >
          {formatParams(effectiveParams)}
        </pre>
      </div>

      {approval.status === "edited" && approval.editedParams ? (
        <p className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="mr-1 inline h-3 w-3" />
          {t("Executed with Owner-modified parameters.")}
        </p>
      ) : null}

      {approval.feedback ? (
        <p className="mt-2 rounded-xl border border-red-200/70 bg-red-50/80 px-3 py-2 text-[11.5px] leading-5 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
          <span className="font-medium">{t("Owner feedback:")}</span>{" "}
          {approval.feedback}
        </p>
      ) : null}

      {isPending ? (
        <div className="mt-3 space-y-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[11.5px] text-zinc-600 dark:text-zinc-300">
            <input
              type="checkbox"
              data-testid="approval-remember"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-300 accent-violet-600"
            />
            {t("Remember this rule (auto-allow matching actions later)")}
          </label>

          {mode === "idle" ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="approval-deny-toggle"
                  disabled={pending}
                  onClick={() => {
                    setLocalError(null);
                    setMode("deny");
                  }}
                  className="h-11 rounded-full bg-[#F3F4F6] text-[13.5px] font-semibold text-[#111827] transition hover:bg-[#E5E7EB] disabled:opacity-50 dark:bg-white/[0.08] dark:text-zinc-100"
                >
                  {t("Deny")}
                </button>
                <button
                  type="button"
                  data-testid="approval-approve"
                  disabled={pending}
                  onClick={handleApprove}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] text-[13.5px] font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  {t("Allow once")}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="approval-allow-task"
                  disabled={pending}
                  onClick={handleApprove}
                  className="h-8 rounded-full border border-[#E5E7EB] px-3 text-[11.5px] font-medium text-[#4B5563] transition hover:bg-[#F9FAFB] disabled:opacity-50 dark:border-white/10 dark:text-zinc-300"
                >
                  {t("Allow for this task")}
                </button>
                <button
                  type="button"
                  data-testid="approval-allow-always"
                  disabled={pending}
                  onClick={handleApproveAlways}
                  className="h-8 rounded-full border border-[#E5E7EB] px-3 text-[11.5px] font-medium text-[#4B5563] transition hover:bg-[#F9FAFB] disabled:opacity-50 dark:border-white/10 dark:text-zinc-300"
                >
                  {t("Always allow")}
                </button>
                <button
                  type="button"
                  data-testid="approval-edit-toggle"
                  disabled={pending}
                  onClick={() => {
                    setEditText(formatParams(approval.params));
                    setLocalError(null);
                    setMode("edit");
                  }}
                  className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium text-[#4B5563] transition hover:bg-[#F3F4F6] disabled:opacity-50 dark:text-zinc-300"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {t("Edit & Approve")}
                </button>
              </div>
            </div>
          ) : null}

          {mode === "edit" ? (
            <div className="space-y-2">
              {isEmailEdit ? (
                <div
                  data-testid="approval-email-editor"
                  className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-white/10 dark:bg-white/[0.02]"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
                    {t("Edit email before approving")}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300">
                      {t("To")}
                      <input
                        data-testid="approval-edit-email-to"
                        value={editString("to")}
                        onChange={(event) =>
                          updateEditParam("to", event.target.value)
                        }
                        className="mt-1 block h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-[12px] text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300">
                      {t("Subject")}
                      <input
                        data-testid="approval-edit-email-subject"
                        value={editString("subject")}
                        onChange={(event) =>
                          updateEditParam("subject", event.target.value)
                        }
                        className="mt-1 block h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-[12px] text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                  </div>
                  <label className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300">
                    {t("Body")}
                    <textarea
                      data-testid="approval-edit-email-body"
                      rows={4}
                      value={editString("body")}
                      onChange={(event) =>
                        updateEditParam("body", event.target.value)
                      }
                      className="muse-scrollbar mt-1 block w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-[12px] leading-5 text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                </div>
              ) : null}
              {isCalendarEdit ? (
                <div
                  data-testid="approval-calendar-editor"
                  className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-white/10 dark:bg-white/[0.02]"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
                    {t("Edit calendar event before approving")}
                  </p>
                  <label className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300">
                    {t("Title")}
                    <input
                      data-testid="approval-edit-calendar-summary"
                      value={editString("summary")}
                      onChange={(event) =>
                        updateEditParam("summary", event.target.value)
                      }
                      className="mt-1 block h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-[12px] text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300">
                      {t("Start time")}
                      <input
                        type="datetime-local"
                        data-testid="approval-edit-calendar-start"
                        value={toDateTimeLocalValue(editParams.start)}
                        onChange={(event) => {
                          const iso = fromDateTimeLocalValue(event.target.value);
                          if (iso) updateEditParam("start", iso);
                        }}
                        className="mt-1 block h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-[12px] text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300">
                      {t("End time")}
                      <input
                        type="datetime-local"
                        data-testid="approval-edit-calendar-end"
                        value={toDateTimeLocalValue(editParams.end)}
                        onChange={(event) => {
                          const iso = fromDateTimeLocalValue(event.target.value);
                          if (iso) updateEditParam("end", iso);
                        }}
                        className="mt-1 block h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-[12px] text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                  </div>
                </div>
              ) : null}
              <label
                htmlFor={`approval-edit-${approval.id}`}
                className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300"
              >
                {t("Modified parameters (JSON)")}
              </label>
              <textarea
                id={`approval-edit-${approval.id}`}
                data-testid="approval-edit-params"
                rows={5}
                value={editText}
                onChange={(event) => setEditText(event.target.value)}
                className="muse-scrollbar block w-full rounded-xl border border-zinc-200 bg-white p-2.5 font-mono text-[11.5px] leading-5 text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  data-testid="approval-edit-submit"
                  disabled={pending}
                  onClick={handleEditSubmit}
                  className="h-8 rounded-lg"
                >
                  <Check className="h-3.5 w-3.5" />
                  {t("Approve edited")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => setMode("idle")}
                  className="h-8 rounded-lg"
                >
                  {t("Cancel")}
                </Button>
              </div>
            </div>
          ) : null}

          {mode === "deny" ? (
            <div className="space-y-2">
              <label
                htmlFor={`approval-deny-${approval.id}`}
                className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300"
              >
                {t("Feedback for Muse")}
              </label>
              <textarea
                id={`approval-deny-${approval.id}`}
                data-testid="approval-deny-feedback"
                rows={2}
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                placeholder={t("Explain why this action should not run…")}
                className="block w-full rounded-xl border border-zinc-200 bg-white p-2.5 text-[12.5px] leading-5 text-zinc-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="approval-deny-submit"
                  disabled={pending}
                  onClick={handleDenySubmit}
                  className="h-8 rounded-lg border-red-200 text-red-600 dark:border-red-500/30 dark:text-red-300"
                >
                  <X className="h-3.5 w-3.5" />
                  {t("Deny with feedback")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => setMode("idle")}
                  className="h-8 rounded-lg"
                >
                  {t("Cancel")}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {localError ? (
        <p
          role="alert"
          className="mt-2 flex items-start gap-1.5 text-[11.5px] text-red-600 dark:text-red-400"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {localError}
        </p>
      ) : null}
    </section>
  );
}
