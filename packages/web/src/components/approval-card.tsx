import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ShieldAlert,
  ShoppingCart,
} from "lucide-react";
import type {
  ApprovalDecisionRequest,
  ApprovalDto,
} from "@muse/shared";
import { useApprovalCard } from "../hooks/use-approval-card";
import { formatApprovalParams } from "../lib/approval-form";
import {
  compactApprovalSummary,
  resolveApprovalTitle,
  riskDetailRows,
  statusStyle,
} from "../lib/approval-display";
import { useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { AdvancedActions } from "./approval/approval-actions";
import { ApprovalDetails } from "./approval/approval-details";
import { DenyApprovalPanel } from "./approval/approval-deny-panel";
import { EditApprovalPanel } from "./approval/approval-edit-panel";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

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


export function ApprovalCard({
  approval,
  pending,
  onDecide,
  density = "full",
}: ApprovalCardProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const {
    mode, setMode, editText, setEditText, feedback, setFeedback,
    localError, setLocalError, handleApprove, handleApproveTask,
    handleApproveSite, handleApproveAlways, handleEditSubmit, handleDenySubmit,
    effectiveParams, editParams, editString, updateEditParam,
    isEmailEdit, isCalendarEdit, isPending, canAlwaysAllow,
  } = useApprovalCard(approval, onDecide);
  const isCompact = density === "compact";
  const isSiteScoped = approval.actionKind === "http" && Boolean(approval.site);
  const style = statusStyle(approval.status);
  const displayTitle = resolveApprovalTitle(approval, isCompact, t);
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
        "animate-fade-up w-full min-w-0 max-w-[720px] bg-fill-primary text-text-primary",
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
                <p className="break-words text-[11.5px] leading-5 text-text-secondary">
                  {approval.humanDescription}
                </p>
              ) : null}
              <p
                className={cn(
                  "text-[11.5px] leading-5 text-text-secondary [overflow-wrap:anywhere]",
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
              {!expanded && canAlwaysAllow ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="approval-quick-always"
                  disabled={pending}
                  onClick={isSiteScoped ? handleApproveSite : handleApproveAlways}
                  className="h-8 rounded-full px-3 text-[12px] font-medium text-text-secondary"
                >
                  {isSiteScoped ? t("Allow for this site") : t("Always allow")}
                </Button>
              ) : null}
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

