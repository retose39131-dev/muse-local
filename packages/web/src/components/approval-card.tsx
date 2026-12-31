import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, ChevronDown, ShieldAlert, ShoppingCart } from "lucide-react";
import type { ApprovalDecisionRequest, ApprovalDto } from "@muse/shared";
import { useApprovalCard } from "../hooks/use-approval-card";
import { formatApprovalParams } from "../lib/approval-form";
import { compactApprovalSummary, resolveApprovalDescription, resolveApprovalTitle, riskDetailRows, statusStyle } from "../lib/approval-display";
import { useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { AdvancedActions } from "./approval/approval-actions";
import { ApprovalDetails } from "./approval/approval-details";
import { DenyApprovalPanel } from "./approval/approval-deny-panel";
import { EditApprovalPanel } from "./approval/approval-edit-panel";
import { AlertBanner } from "./ui/alert-banner";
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
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const {
    mode, setMode, editText, setEditText, feedback, setFeedback,
    localError, setLocalError, handleApprove, handleApproveTask,
    handleApproveSite, handleApproveAlways, handleEditSubmit,
    handleDenyNow, handleDenySubmit,
    effectiveParams, editParams, editString, updateEditParam,
    isEmailEdit, isCalendarEdit, isPending, canAlwaysAllow,
  } = useApprovalCard(approval, onDecide);
  const isCompact = density === "compact";
  const isSiteScoped = approval.actionKind === "http" && Boolean(approval.site);
  const style = statusStyle(approval.status);
  const displayTitle = resolveApprovalTitle(approval, isCompact, t, locale);
  const displayDescription = resolveApprovalDescription(approval, t, locale);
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
          ? "rounded-2xl px-4 py-3 ring-1 ring-fill-divider"
          : "rounded-3xl p-5 shadow-elevation-2 ring-1 ring-fill-divider",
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
            <Badge tone={style.tone} framed data-testid="approval-status">
              {t(style.label)}
            </Badge>
            {showDetails && isSensitiveWrite ? (
              <Badge tone="danger" data-testid="approval-risk-badge">
                <ShieldAlert />
                {t("Sensitive Write")}
              </Badge>
            ) : null}
          </div>
          {isCompact ? (
            <p
              data-testid="approval-compact-summary"
              className="mt-0.5 truncate text-[12px] leading-5 text-text-secondary"
            >
              {compactApprovalSummary(approval, t, locale)}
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
              {isCompact && isSensitiveWrite ? (
                <p className="break-words text-[11.5px] leading-5 text-text-secondary">
                  {displayDescription}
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
            description={displayDescription}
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
        <AlertBanner tone="error" className="mt-2">
          <span className="font-medium">{t("Owner feedback:")}</span>{" "}
          {approval.feedback}
        </AlertBanner>
      ) : null}

      {isPending ? (
        <div className={cn(isCompact ? "mt-2.5 flex flex-col gap-2" : "mt-3 flex flex-col gap-3")}>
          {isCompact ? (
            <div className="flex flex-wrap items-center gap-2">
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
                variant="secondary"
                size="sm"
                data-testid="approval-deny-now"
                disabled={pending}
                onClick={handleDenyNow}
                className="h-8 rounded-full px-3.5 text-[12.5px] font-semibold"
              >
                {t("Deny")}
              </Button>
              {!expanded && canAlwaysAllow ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="approval-quick-always"
                  disabled={pending}
                  onClick={isSiteScoped ? handleApproveSite : handleApproveAlways}
                  className="px-3 text-[12px]"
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
                  onDenyWithFeedback={startDeny}
                  onEdit={startEdit}
                  t={t}
                />
              ) : null
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    size="lg"
                    data-testid="approval-approve"
                    disabled={pending}
                    onClick={handleApprove}
                    className="w-full"
                  >
                    <Check data-icon="inline-start" />
                    {t("Allow once")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    data-testid="approval-deny-now"
                    disabled={pending}
                    onClick={handleDenyNow}
                    className="w-full"
                  >
                    {t("Deny")}
                  </Button>
                </div>
                <AdvancedActions
                  approval={approval}
                  pending={pending}
                  canAlwaysAllow={canAlwaysAllow}
                  onApproveTask={handleApproveTask}
                  onApproveSite={handleApproveSite}
                  onApproveAlways={handleApproveAlways}
                  onDenyWithFeedback={startDeny}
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
        <AlertBanner tone="error" className="mt-2">
          {localError}
        </AlertBanner>
      ) : null}
    </section>
  );
}

