import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Globe,
  Pencil,
  ShieldAlert,
  ShoppingCart,
  X,
} from "lucide-react";
import type {
  ApprovalDecisionRequest,
  ApprovalDto,
  SensitiveWriteCategory,
} from "@muse/shared";
import { useApprovalCard } from "../hooks/use-approval-card";
import {
  formatApprovalParams,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from "../lib/approval-form";
import { useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

type ApprovalCardDensity = "full" | "compact";

interface ApprovalCardProps {
  approval: ApprovalDto;
  pending: boolean;
  onDecide: (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ) => Promise<boolean>;
  density?: ApprovalCardDensity;
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

function statusStyle(status: ApprovalDto["status"]): {
  label: string;
  className: string;
} {
  switch (status) {
    case "pending":
      return {
        label: "Pending approval",
        className:
          "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning",
      };
    case "approved":
      return {
        label: "Approved",
        className: "border-transparent bg-status-success-tint text-text-success",
      };
    case "edited":
      return {
        label: "Edited & approved",
        className: "border-transparent bg-status-success-tint text-text-success",
      };
    case "denied":
      return {
        label: "Denied",
        className:
          "border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive",
      };
    case "expired":
      return {
        label: "Expired",
        className: "border-fill-divider bg-fill-secondary text-text-secondary",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        className: "border-fill-divider bg-fill-secondary text-text-secondary",
      };
  }
}

const RISK_CATEGORY_LABELS: Record<SensitiveWriteCategory, string> = {
  credential_fill: "Credential fill",
  protected_system_file: "Protected System File change",
  email_send: "Email send",
  destructive_delete: "Destructive delete",
  payment_submit: "Checkout or payment submission",
};

function riskDetailRows(
  approval: ApprovalDto,
  t: Translate,
): Array<{ key: string; label: string; value: string }> {
  const params = approval.editedParams ?? approval.params;
  const rows: Array<{ key: string; label: string; value: string }> = [];
  const add = (key: string, label: string, value: unknown) => {
    if (typeof value === "string" && value.trim()) {
      rows.push({ key, label, value: value.trim() });
    }
  };
  const site = approval.site ?? approval.target;
  if (site) rows.push({ key: "site-target", label: t("Site / Target"), value: site });
  add("site", t("Site"), params.url);
  add("recipient", t("Recipient"), params.to ?? params.recipient);
  add("subject", t("Subject"), params.subject);
  add("resource", t("Resource"), params.path ?? params.name ?? params.file ?? params.fileName);
  add("credential", t("Credential"), params.credentialName ?? params.credentialId);
  add("username", t("Username"), params.username);
  return rows;
}

function compactApprovalSummary(approval: ApprovalDto): string {
  const params = approval.editedParams ?? approval.params;
  const read = (key: string): string | null => {
    const value = params[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const recipient = read("to") ?? read("recipient");
  const subject = read("subject");
  const parts = [recipient, subject].filter((part): part is string => Boolean(part));
  if (parts.length > 0) return parts.join(" · ");
  const resource =
    read("path") ?? read("name") ?? read("file") ?? read("fileName");
  const site = approval.site ?? approval.target;
  if (resource) return site ? `${site} · ${resource}` : resource;
  if (approval.humanDescription) return approval.humanDescription;
  return site ?? approval.humanTitle;
}

function RiskPreview({
  approval,
  riskRows,
  t,
}: {
  approval: ApprovalDto;
  riskRows: Array<{ key: string; label: string; value: string }>;
  t: Translate;
}) {
  return (
    <div
      data-testid="approval-risk-preview"
      data-risk-category={approval.riskCategory ?? ""}
      className="rounded-2xl bg-fill-secondary p-3.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-destructive">
          {t("High-risk approval preview")}
        </span>
        <Badge tone="danger" data-testid="approval-risk-category">
          {t(
            approval.riskCategory
              ? RISK_CATEGORY_LABELS[approval.riskCategory]
              : "Sensitive Write",
          )}
        </Badge>
      </div>
      <dl className="mt-2.5 flex flex-col gap-1.5 text-[12px] leading-5">
        <div className="flex gap-2">
          <dt className="w-28 shrink-0 text-text-secondary">{t("Action")}</dt>
          <dd className="min-w-0 flex-1 font-medium text-text-primary">
            {approval.humanTitle}
          </dd>
        </div>
        {riskRows.map((row) => (
          <div key={row.key} className="flex gap-2">
            <dt className="w-28 shrink-0 text-text-secondary">{row.label}</dt>
            <dd className="min-w-0 flex-1 break-words font-mono text-[11.5px] text-text-primary">
              {row.value}
            </dd>
          </div>
        ))}
        <div className="flex gap-2">
          <dt className="w-28 shrink-0 text-text-secondary">{t("Impact")}</dt>
          <dd className="min-w-0 flex-1 text-text-primary">
            {approval.humanDescription}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function ApprovalDetails({
  approval,
  effectiveParams,
  isSensitiveWrite,
  riskRows,
  t,
}: {
  approval: ApprovalDto;
  effectiveParams: Record<string, unknown>;
  isSensitiveWrite: boolean;
  riskRows: Array<{ key: string; label: string; value: string }>;
  t: Translate;
}) {
  if (isSensitiveWrite) {
    return (
      <RiskPreview approval={approval} riskRows={riskRows} t={t} />
    );
  }
  return (
    <div className="rounded-2xl bg-fill-secondary p-3.5">
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">
        {t("Action details")}
      </p>
      <pre
        data-testid="approval-params"
        className="muse-scrollbar mt-1.5 max-h-52 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-5 text-text-secondary"
      >
        {formatApprovalParams(effectiveParams)}
      </pre>
    </div>
  );
}

function AdvancedActions({
  approval,
  pending,
  canAlwaysAllow,
  onApproveTask,
  onApproveSite,
  onApproveAlways,
  onEdit,
  t,
}: {
  approval: ApprovalDto;
  pending: boolean;
  canAlwaysAllow: boolean;
  onApproveTask: () => void;
  onApproveSite: () => void;
  onApproveAlways: () => void;
  onEdit: () => void;
  t: Translate;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {approval.runId ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="approval-allow-task"
          disabled={pending}
          onClick={onApproveTask}
          className="h-8 rounded-full px-3 text-[11.5px] font-medium text-text-secondary"
        >
          {t("Allow for this task")}
        </Button>
      ) : null}
      {approval.site && canAlwaysAllow ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="approval-allow-site"
          disabled={pending}
          onClick={onApproveSite}
          className="h-8 rounded-full px-3 text-[11.5px] font-medium text-text-secondary"
        >
          <Globe data-icon="inline-start" />
          {t("Allow for this site")}
        </Button>
      ) : null}
      {canAlwaysAllow ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="approval-allow-always"
          disabled={pending}
          onClick={onApproveAlways}
          className="h-8 rounded-full px-3 text-[11.5px] font-medium text-text-secondary"
        >
          {t("Always allow")}
        </Button>
      ) : (
        <span
          data-testid="approval-always-disabled-note"
          className="text-[10.5px] text-text-destructive"
        >
          {t("Sensitive Write cannot be set to Always allow")}
        </span>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-testid="approval-edit-toggle"
        disabled={pending}
        onClick={onEdit}
        className="ml-auto h-8 rounded-full px-3 text-[11.5px] font-medium text-text-secondary"
      >
        <Pencil data-icon="inline-start" />
        {t("Edit & Approve")}
      </Button>
    </div>
  );
}

function EditApprovalPanel({
  approval,
  pending,
  editText,
  setEditText,
  editParams,
  editString,
  updateEditParam,
  isEmailEdit,
  isCalendarEdit,
  onApproveEdited,
  onCancel,
  t,
}: {
  approval: ApprovalDto;
  pending: boolean;
  editText: string;
  setEditText: (value: string) => void;
  editParams: Record<string, unknown>;
  editString: (key: string) => string;
  updateEditParam: (key: string, value: unknown) => void;
  isEmailEdit: boolean;
  isCalendarEdit: boolean;
  onApproveEdited: () => void;
  onCancel: () => void;
  t: Translate;
}) {
  return (
    <div className="flex flex-col gap-2">
      {isEmailEdit ? (
        <div
          data-testid="approval-email-editor"
          className="flex flex-col gap-2 rounded-xl border border-fill-divider bg-fill-secondary p-3"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
            {t("Edit email before approving")}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("To")}
              <input
                data-testid="approval-edit-email-to"
                value={editString("to")}
                onChange={(event) => updateEditParam("to", event.target.value)}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("Subject")}
              <input
                data-testid="approval-edit-email-subject"
                value={editString("subject")}
                onChange={(event) => updateEditParam("subject", event.target.value)}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
          </div>
          <label className="block text-[11.5px] font-medium text-text-secondary">
            {t("Body")}
            <Textarea
              data-testid="approval-edit-email-body"
              rows={4}
              value={editString("body")}
              onChange={(event) => updateEditParam("body", event.target.value)}
              className="muse-scrollbar mt-1 block w-full rounded-lg border border-fill-divider bg-fill-primary p-2.5 text-[12px] leading-5 text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
            />
          </label>
        </div>
      ) : null}
      {isCalendarEdit ? (
        <div
          data-testid="approval-calendar-editor"
          className="flex flex-col gap-2 rounded-xl border border-fill-divider bg-fill-secondary p-3"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
            {t("Edit calendar event before approving")}
          </p>
          <label className="block text-[11.5px] font-medium text-text-secondary">
            {t("Title")}
            <input
              data-testid="approval-edit-calendar-summary"
              value={editString("summary")}
              onChange={(event) => updateEditParam("summary", event.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("Start time")}
              <input
                type="datetime-local"
                data-testid="approval-edit-calendar-start"
                value={toDateTimeLocalValue(editParams.start)}
                onChange={(event) => {
                  const iso = fromDateTimeLocalValue(event.target.value);
                  if (iso) updateEditParam("start", iso);
                }}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
            <label className="block text-[11.5px] font-medium text-text-secondary">
              {t("End time")}
              <input
                type="datetime-local"
                data-testid="approval-edit-calendar-end"
                value={toDateTimeLocalValue(editParams.end)}
                onChange={(event) => {
                  const iso = fromDateTimeLocalValue(event.target.value);
                  if (iso) updateEditParam("end", iso);
                }}
                className="mt-1 block h-9 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
              />
            </label>
          </div>
        </div>
      ) : null}
      <label
        htmlFor={`approval-edit-${approval.id}`}
        className="block text-[11.5px] font-medium text-text-secondary"
      >
        {t("Modified parameters (JSON)")}
      </label>
      <Textarea
        id={`approval-edit-${approval.id}`}
        data-testid="approval-edit-params"
        rows={5}
        value={editText}
        onChange={(event) => setEditText(event.target.value)}
        className="muse-scrollbar block w-full rounded-xl border border-fill-divider bg-fill-primary p-2.5 font-mono text-[11.5px] leading-5 text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          data-testid="approval-edit-submit"
          disabled={pending}
          onClick={onApproveEdited}
          className="h-8 rounded-lg"
        >
          <Check data-icon="inline-start" />
          {t("Approve edited")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={onCancel}
          className="h-8 rounded-lg"
        >
          {t("Cancel")}
        </Button>
      </div>
    </div>
  );
}

function DenyApprovalPanel({
  approval,
  pending,
  feedback,
  setFeedback,
  onDeny,
  onCancel,
  t,
}: {
  approval: ApprovalDto;
  pending: boolean;
  feedback: string;
  setFeedback: (value: string) => void;
  onDeny: () => void;
  onCancel: () => void;
  t: Translate;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={`approval-deny-${approval.id}`}
        className="block text-[11.5px] font-medium text-text-secondary"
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
        className="block w-full rounded-xl border border-fill-divider bg-fill-primary p-2.5 text-[12.5px] leading-5 text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="approval-deny-submit"
          disabled={pending}
          onClick={onDeny}
          className="h-8 rounded-lg border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] text-text-destructive"
        >
          <X data-icon="inline-start" />
          {t("Deny with feedback")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={onCancel}
          className="h-8 rounded-lg"
        >
          {t("Cancel")}
        </Button>
      </div>
    </div>
  );
}

export function ApprovalCard({
  approval,
  pending,
  onDecide,
  density = "full",
}: ApprovalCardProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const {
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
    handleDenySubmit,
    effectiveParams,
    editParams,
    editString,
    updateEditParam,
    isEmailEdit,
    isCalendarEdit,
    isPending,
    canAlwaysAllow,
  } = useApprovalCard(approval, onDecide);
  const isCompact = density === "compact";
  const style = statusStyle(approval.status);
  const actionTitle =
    approval.toolName === "browser_fill_credential"
      ? t("Fill login with saved credential")
      : approval.target === "gmail"
        ? t("Send email with Muse")
        : approval.actionKind === "connector"
          ? t("Allow Muse to use {target}", { target: approval.target })
          : approval.actionKind === "http"
            ? t("Allow access to {target}", { target: approval.target })
            : t("Allow Muse to run this action");
  const displayTitle = isCompact
    ? approval.humanTitle || actionTitle
    : actionTitle;
  const isSensitiveWrite = approval.riskLevel === "sensitive_write";
  const riskRows = isSensitiveWrite ? riskDetailRows(approval, t) : [];
  const showDetails = !isCompact || expanded;
  const ActionIcon =
    approval.method.includes("order") ||
    approval.method.includes("checkout") ||
    approval.method.includes("pay")
      ? ShoppingCart
      : isCompact
        ? AlertTriangle
        : ShieldAlert;
  const startEdit = () => {
    setEditText(formatApprovalParams(approval.params));
    setLocalError(null);
    setMode("edit");
  };
  const startDeny = () => {
    setLocalError(null);
    setExpanded(true);
    setMode("deny");
  };

  return (
    <section
      data-testid="approval-card"
      data-approval-id={approval.id}
      data-status={approval.status}
      data-target={approval.target}
      data-density={density}
      className={cn(
        "animate-fade-up w-full max-w-[720px] bg-fill-primary text-text-primary",
        isCompact
          ? "rounded-2xl px-4 py-3 ring-1 ring-black/[0.06]"
          : "rounded-3xl p-5 shadow-[0_18px_50px_-30px_rgba(17,24,39,0.3)] ring-1 ring-black/[0.06]",
      )}
    >
      <div className={cn("flex items-start", isCompact ? "gap-2.5" : "gap-3")}>
        <span
          className={cn(
            "inline-flex shrink-0 items-center justify-center bg-fill-secondary",
            isCompact
              ? "size-7 rounded-lg text-text-warning"
              : "size-9 rounded-xl text-text-primary",
          )}
        >
          <ActionIcon
            className={isCompact ? "size-4" : "size-[18px]"}
            strokeWidth={1.9}
          />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className={cn(
                "min-w-0 truncate font-semibold tracking-[-0.01em] text-text-primary",
                isCompact ? "text-[13.5px] leading-5" : "text-[15px] leading-6",
              )}
            >
              {displayTitle}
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
            {showDetails && isSensitiveWrite ? (
              <Badge tone="danger" data-testid="approval-risk-badge">
                <ShieldAlert className="size-3" />
                {t("Sensitive Write")}
              </Badge>
            ) : null}
          </div>
          {isCompact ? (
            <p
              data-testid="approval-compact-summary"
              className="mt-0.5 truncate text-[12px] leading-5 text-text-secondary"
            >
              {compactApprovalSummary(approval)}
            </p>
          ) : (
            <p className="mt-1 text-[12.5px] leading-5 text-text-secondary">
              {t(
                "Verify the details carefully before approving. Muse will pause until you decide.",
              )}
            </p>
          )}
          {showDetails ? (
            <div className={cn(isCompact && "mt-2")}>
              {isCompact ? (
                <p className="text-[11.5px] leading-5 text-text-secondary">
                  {approval.humanDescription}
                </p>
              ) : null}
              <p
                className={cn(
                  "text-[11.5px] leading-5 text-text-secondary",
                  isCompact ? "mt-0.5" : "mt-1",
                )}
              >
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
          ) : null}
        </div>
      </div>

      {showDetails ? (
        <div
          data-testid={isCompact ? "approval-compact-details" : undefined}
          className={cn(isCompact ? "mt-3 flex flex-col gap-2" : "mt-4")}
        >
          <ApprovalDetails
            approval={approval}
            effectiveParams={effectiveParams}
            isSensitiveWrite={isSensitiveWrite}
            riskRows={riskRows}
            t={t}
          />
          {approval.status === "edited" && approval.editedParams ? (
            <p className="mt-2 text-[11px] text-text-success">
              <CheckCircle2 className="mr-1 inline size-3" />
              {t("Executed with Owner-modified parameters.")}
            </p>
          ) : null}
        </div>
      ) : null}

      {approval.feedback ? (
        <p className="mt-2 rounded-xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-3 py-2 text-[11.5px] leading-5 text-text-destructive">
          <span className="font-medium">{t("Owner feedback:")}</span>{" "}
          {approval.feedback}
        </p>
      ) : null}

      {isPending ? (
        <div className={cn(isCompact ? "mt-2.5 flex flex-col gap-2" : "mt-3 flex flex-col gap-3")}>
          {isCompact ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="approval-deny-toggle"
                disabled={pending}
                onClick={startDeny}
                className="h-8 rounded-full px-3.5 text-[12.5px] font-semibold"
              >
                {t("Deny")}
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="approval-approve"
                disabled={pending}
                onClick={handleApprove}
                className="h-8 rounded-full px-3.5 text-[12.5px] font-semibold"
              >
                <Check data-icon="inline-start" />
                {t("Allow once")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="approval-compact-expand"
                aria-expanded={expanded}
                disabled={pending}
                onClick={() => setExpanded((value) => !value)}
                className="ml-auto h-8 rounded-full px-2.5 text-[11.5px] font-medium"
              >
                {expanded ? t("Collapse") : t("Expand more")}
                <ChevronDown
                  data-icon="inline-end"
                  className={cn("transition-transform", expanded && "rotate-180")}
                />
              </Button>
            </div>
          ) : null}

          {mode === "idle" ? (
            isCompact ? (
              expanded ? (
                <AdvancedActions
                  approval={approval}
                  pending={pending}
                  canAlwaysAllow={canAlwaysAllow}
                  onApproveTask={handleApproveTask}
                  onApproveSite={handleApproveSite}
                  onApproveAlways={handleApproveAlways}
                  onEdit={startEdit}
                  t={t}
                />
              ) : null
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    data-testid="approval-deny-toggle"
                    disabled={pending}
                    onClick={startDeny}
                    className="h-11 w-full rounded-full bg-fill-secondary text-[13.5px] font-semibold text-text-primary hover:bg-fill-divider"
                  >
                    {t("Deny")}
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    data-testid="approval-approve"
                    disabled={pending}
                    onClick={handleApprove}
                    className="h-11 w-full rounded-full text-[13.5px] font-semibold"
                  >
                    <Check data-icon="inline-start" />
                    {t("Allow once")}
                  </Button>
                </div>
                <AdvancedActions
                  approval={approval}
                  pending={pending}
                  canAlwaysAllow={canAlwaysAllow}
                  onApproveTask={handleApproveTask}
                  onApproveSite={handleApproveSite}
                  onApproveAlways={handleApproveAlways}
                  onEdit={startEdit}
                  t={t}
                />
              </div>
            )
          ) : null}

          {mode === "edit" ? (
            <EditApprovalPanel
              approval={approval}
              pending={pending}
              editText={editText}
              setEditText={setEditText}
              editParams={editParams}
              editString={editString}
              updateEditParam={updateEditParam}
              isEmailEdit={isEmailEdit}
              isCalendarEdit={isCalendarEdit}
              onApproveEdited={handleEditSubmit}
              onCancel={() => setMode("idle")}
              t={t}
            />
          ) : null}

          {mode === "deny" ? (
            <DenyApprovalPanel
              approval={approval}
              pending={pending}
              feedback={feedback}
              setFeedback={setFeedback}
              onDeny={handleDenySubmit}
              onCancel={() => setMode("idle")}
              t={t}
            />
          ) : null}
        </div>
      ) : null}

      {localError ? (
        <p
          role="alert"
          className="mt-2 flex items-start gap-1.5 text-[11.5px] text-text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          {localError}
        </p>
      ) : null}
    </section>
  );
}
