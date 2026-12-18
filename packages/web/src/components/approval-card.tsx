import { Textarea } from "./ui/textarea";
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
import { useApprovalCard } from "../hooks/use-approval-card";
import {
  formatApprovalParams,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from "../lib/approval-form";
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

export function ApprovalCard({
  approval,
  pending,
  onDecide,
}: ApprovalCardProps) {
  const { t } = useI18n();
  const {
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
  } = useApprovalCard(approval, onDecide);
  const style = statusStyle(approval.status);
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

  return (
    <section
      data-testid="approval-card"
      data-approval-id={approval.id}
      data-status={approval.status}
      data-target={approval.target}
      className="animate-fade-up w-full max-w-[720px] rounded-3xl bg-white p-5 text-[var(--text-primary)] shadow-[0_18px_50px_-30px_rgba(17,24,39,0.3)] ring-1 ring-black/[0.06] dark:bg-[#202022] dark:text-zinc-100 dark:ring-white/10"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--fill-secondary)] text-[var(--text-primary)] dark:bg-white/10 dark:text-zinc-100">
          <ActionIcon className="size-[18px]" strokeWidth={1.9} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold leading-6 tracking-[-0.01em] text-[var(--text-primary)] dark:text-zinc-100">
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
          <p className="mt-1 text-[12.5px] leading-5 text-[var(--text-secondary)] dark:text-zinc-400">
            {t("Verify the details carefully before approving. Muse will pause until you decide.")}
          </p>
          <p className="mt-1 text-[11.5px] leading-5 text-[var(--text-secondary)] dark:text-zinc-400">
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

      <div className="mt-4 rounded-2xl bg-[var(--fill-secondary)] p-3.5 dark:bg-white/[0.06]">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
          {t("Action details")}
        </p>
        <pre
          data-testid="approval-params"
          className="muse-scrollbar mt-1.5 max-h-52 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-5 text-zinc-700 dark:text-zinc-200"
        >
          {formatApprovalParams(effectiveParams)}
        </pre>
      </div>

      {approval.status === "edited" && approval.editedParams ? (
        <p className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="mr-1 inline size-3" />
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
        <div className="mt-3 flex flex-col gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[11.5px] text-zinc-600 dark:text-zinc-300">
            <input
              type="checkbox"
              data-testid="approval-remember"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              className="size-3.5 rounded border-zinc-300 accent-violet-600"
            />
            {t("Remember this rule (auto-allow matching actions later)")}
          </label>

          {mode === "idle" ? (
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="approval-deny-toggle"
                  disabled={pending}
                  onClick={() => {
                    setLocalError(null);
                    setMode("deny");
                  }}
                  className="h-11 rounded-full bg-[var(--fill-secondary)] text-[13.5px] font-semibold text-[var(--text-primary)] transition hover:bg-[var(--fill-divider)] disabled:opacity-50 dark:bg-white/[0.08] dark:text-zinc-100"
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
                  <Check className="size-4" />
                  {t("Allow once")}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="approval-allow-task"
                  disabled={pending}
                  onClick={handleApprove}
                  className="h-8 rounded-full border border-[var(--fill-divider)] px-3 text-[11.5px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-primary)] disabled:opacity-50 dark:border-white/10 dark:text-zinc-300"
                >
                  {t("Allow for this task")}
                </button>
                <button
                  type="button"
                  data-testid="approval-allow-always"
                  disabled={pending}
                  onClick={handleApproveAlways}
                  className="h-8 rounded-full border border-[var(--fill-divider)] px-3 text-[11.5px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-primary)] disabled:opacity-50 dark:border-white/10 dark:text-zinc-300"
                >
                  {t("Always allow")}
                </button>
                <button
                  type="button"
                  data-testid="approval-edit-toggle"
                  disabled={pending}
                  onClick={() => {
                    setEditText(formatApprovalParams(approval.params));
                    setLocalError(null);
                    setMode("edit");
                  }}
                  className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--fill-secondary)] disabled:opacity-50 dark:text-zinc-300"
                >
                  <Pencil className="size-3.5" />
                  {t("Edit & Approve")}
                </button>
              </div>
            </div>
          ) : null}

          {mode === "edit" ? (
            <div className="flex flex-col gap-2">
              {isEmailEdit ? (
                <div
                  data-testid="approval-email-editor"
                  className="flex flex-col gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-white/10 dark:bg-white/[0.02]"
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
                    <Textarea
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
                  className="flex flex-col gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-white/10 dark:bg-white/[0.02]"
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
              <Textarea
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
                  <Check className="size-3.5" />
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
            <div className="flex flex-col gap-2">
              <label
                htmlFor={`approval-deny-${approval.id}`}
                className="block text-[11.5px] font-medium text-zinc-600 dark:text-zinc-300"
              >
                {t("Feedback for Muse")}
              </label>
              <Textarea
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
                  <X className="size-3.5" />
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
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          {localError}
        </p>
      ) : null}
    </section>
  );
}
