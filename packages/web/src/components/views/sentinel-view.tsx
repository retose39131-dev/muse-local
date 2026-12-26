import { useEffect, useRef } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { Select } from "../ui/select";
import {
  ArrowDown,
  ArrowUp,
  Filter,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { PolicyDto, PolicyEffect } from "@muse/shared";
import {
  EMPTY_POLICY_FORM,
  policyToForm,
  useSentinel,
  type PolicyFormState,
} from "../../hooks/use-sentinel";
import { useI18n, localeCode } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { sentinelReasonText } from "../../lib/sentinel-reason";
import { ApprovalCard } from "../approval-card";
import { ApprovalHistoryItem } from "../common/approval-history-item";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function effectBadge(effect: PolicyEffect): string {
  switch (effect) {
    case "allow":
      return "border-transparent bg-status-success-tint text-text-success";
    case "deny":
      return "border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] text-text-destructive";
    case "ask":
      return "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning";
  }
}

function effectLabel(effect: PolicyEffect): string {
  switch (effect) {
    case "allow":
      return "Allow";
    case "ask":
      return "Ask";
    case "deny":
      return "Deny";
  }
}

function policyMatchSummary(policy: PolicyDto): string {
  const parts: string[] = [];
  if (policy.target) parts.push(`target=${policy.target}`);
  if (policy.connector) parts.push(`connector=${policy.connector}`);
  if (policy.action) parts.push(`action=${policy.action}`);
  if (policy.host) parts.push(`host=${policy.host}`);
  if (policy.method) parts.push(`method=${policy.method}`);
  if (policy.path) parts.push(`path=${policy.path}`);
  return parts.join(" · ");
}

export interface SentinelPolicyPrefill {
  nonce: number;
  mode: "edit" | "new";
  policyId?: string;
  draft?: Partial<PolicyFormState>;
}

export function SentinelView({
  prefill = null,
}: {
  prefill?: SentinelPolicyPrefill | null;
} = {}) {
  const { t } = useI18n();
  const {
    policies,
    audit,
    pendingApprovals,
    approvalHistory,
    approvalPendingId,
    revokingApprovalId,
    loading,
    notice,
    setNotice,
    form,
    setForm,
    editingId,
    setEditingId,
    busy,
    filters,
    setFilters,
    loadAudit,
    loadPolicies,
    loadApprovals,
    resetForm,
    handleSubmit,
    handleDelete,
    handleMove,
    handleToggleEnabled,
    handleApplyFilters,
    handleDecideApproval,
    handleRevokeApproval,
  } = useSentinel();
  const policyFormRef = useRef<HTMLFormElement | null>(null);
  const appliedPrefillRef = useRef<number | null>(null);

  useEffect(() => {
    if (!prefill || appliedPrefillRef.current === prefill.nonce) return;
    const focusForm = () => {
      policyFormRef.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "start",
      });
      policyFormRef.current
        ?.querySelector<HTMLInputElement>('[data-testid="policy-name-input"]')
        ?.focus();
    };
    if (prefill.mode === "edit") {
      if (!prefill.policyId) return;
      const policy = policies.find((item) => item.id === prefill.policyId);
      if (!policy) return;
      setEditingId(policy.id);
      setForm(policyToForm(policy));
      setNotice(null);
      appliedPrefillRef.current = prefill.nonce;
      focusForm();
      return;
    }
    setEditingId(null);
    setForm({ ...EMPTY_POLICY_FORM, ...prefill.draft });
    setNotice(null);
    appliedPrefillRef.current = prefill.nonce;
    focusForm();
  }, [prefill, policies, setEditingId, setForm, setNotice]);

  return (
    <div className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-5xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex size-11 items-center justify-center rounded-2xl border border-fill-divider bg-fill-primary text-text-secondary shadow-sm">
            <ShieldCheck className="size-5" strokeWidth={1.9} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-text-tertiary">
              {t("Security authority")}
            </p>
            <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-text-primary sm:text-[34px]">
              {t("Sentinel")}
            </h1>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto h-9 rounded-xl"
            onClick={() => {
              void loadPolicies();
              void loadAudit();
              void loadApprovals();
            }}
          >
            <RefreshCw className="size-3.5" />
            {t("Refresh")}
          </Button>
        </div>
        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-text-secondary">
          {t(
            "Policy rules and the immutable outbound audit stream. Explicit Deny beats Allow/Ask; the most specific rule wins before layered defaults.",
          )}
        </p>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="sentinel-notice">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        {pendingApprovals.length > 0 ? (
          <section
            aria-labelledby="pending-approvals-heading"
            data-testid="sentinel-pending-approvals"
            className="mt-6"
          >
            <h2
              id="pending-approvals-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
            >
              {t("Pending approvals")}
            </h2>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {pendingApprovals.map((approval) => (
                <ApprovalCard
                  key={approval.id}
                  approval={approval}
                  pending={approvalPendingId === approval.id}
                  onDecide={handleDecideApproval}
                />
              ))}
            </div>
          </section>
        ) : null}

        <section
          aria-labelledby="approval-history-heading"
          data-testid="sentinel-approval-history"
          className="mt-6"
        >
          <h2
            id="approval-history-heading"
            className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
          >
            {t("Approval history")}
          </h2>
          {approvalHistory.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-fill-divider px-4 py-5 text-[12.5px] text-text-tertiary">
              {t("No approval history yet")}
            </p>
          ) : (
            <div className="mt-3 flex flex-col gap-1 rounded-2xl border border-fill-divider bg-fill-primary p-3 shadow-sm backdrop-blur">
              {approvalHistory.map((approval) => (
                <ApprovalHistoryItem
                  key={approval.id}
                  approval={approval}
                  revoking={revokingApprovalId === approval.id}
                  onRevoke={(approvalId) => {
                    void handleRevokeApproval(approvalId);
                  }}
                />
              ))}
            </div>
          )}
        </section>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <section aria-labelledby="policies-heading">
            <h2
              id="policies-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
            >
              {t("Policies")}
            </h2>

            <form
              ref={policyFormRef}
              data-testid="sentinel-policy-form"
              onSubmit={handleSubmit}
              className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
            >
              <div className="flex items-center gap-2">
                <Plus className="size-3.5 text-text-tertiary" />
                <h3 className="text-[12.5px] font-semibold text-text-primary">
                  {t(editingId ? "Edit policy" : "New policy")}
                </h3>
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Name")}
                  </span>
                  <Input
                    data-testid="policy-name-input"
                    aria-label={t("Policy name")}
                    value={form.name}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    placeholder={t("Ask before sending Gmail")}
                    className="h-9 rounded-xl"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Effect")}
                  </span>
                  <Select
                    data-testid="policy-effect-select"
                    aria-label={t("Policy effect")}
                    value={form.effect}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        effect: event.target.value as PolicyEffect,
                      }))
                    }
                    className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
                  >
                    <option value="allow">{t("Allow")}</option>
                    <option value="ask">{t("Ask")}</option>
                    <option value="deny">{t("Deny")}</option>
                  </Select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Target")}
                  </span>
                  <Input
                    data-testid="policy-target-input"
                    aria-label={t("Policy target")}
                    value={form.target}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        target: event.target.value,
                      }))
                    }
                    placeholder="sandbox / routine / gmail"
                    className="h-9 rounded-xl font-mono text-[12.5px]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Connector")}
                  </span>
                  <Input
                    data-testid="policy-connector-input"
                    aria-label={t("Policy connector")}
                    value={form.connector}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        connector: event.target.value,
                      }))
                    }
                    placeholder="gmail"
                    className="h-9 rounded-xl font-mono text-[12.5px]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Action")}
                  </span>
                  <Input
                    data-testid="policy-action-input"
                    aria-label={t("Policy action")}
                    value={form.action}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        action: event.target.value,
                      }))
                    }
                    placeholder="send_email"
                    className="h-9 rounded-xl font-mono text-[12.5px]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Host")}
                  </span>
                  <Input
                    data-testid="policy-host-input"
                    aria-label={t("Policy host")}
                    value={form.host}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        host: event.target.value,
                      }))
                    }
                    placeholder="example.com"
                    className="h-9 rounded-xl font-mono text-[12.5px]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                      {t("Method")}
                    </span>
                    <Input
                      data-testid="policy-method-input"
                      aria-label={t("Policy method")}
                      value={form.method}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          method: event.target.value,
                        }))
                      }
                      placeholder="POST"
                      className="h-9 rounded-xl font-mono text-[12.5px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                      {t("Path")}
                    </span>
                    <Input
                      data-testid="policy-path-input"
                      aria-label={t("Policy path")}
                      value={form.path}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          path: event.target.value,
                        }))
                      }
                      placeholder="/submit"
                      className="h-9 rounded-xl font-mono text-[12.5px]"
                    />
                  </label>
                </div>
              </div>
              <p className="mt-2 text-[10.5px] text-text-tertiary">
                {t(
                  "Provide at least one match field. Tool policies should bind target and an exact path; host paths support wildcards like /api/*.",
                )}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11.5px] text-text-secondary">
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        enabled: event.target.checked,
                      }))
                    }
                    className="size-3.5 accent-accent"
                  />
                  {t("Enabled")}
                </label>
                <Button
                  type="submit"
                  size="sm"
                  data-testid="policy-submit"
                  disabled={busy}
                  className="ml-auto h-8 rounded-lg"
                >
                  {t(editingId ? "Update policy" : "Create policy")}
                </Button>
                {editingId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetForm}
                    className="h-8 rounded-lg"
                  >
                    {t("Cancel")}
                  </Button>
                ) : null}
              </div>
            </form>

            <div data-testid="policy-list" className="mt-4 flex flex-col gap-2.5">
              {loading ? (
                <p className="text-xs text-text-tertiary">{t("Loading policies…")}</p>
              ) : policies.length === 0 ? (
                <EmptyState
                  description={t(
                    "No explicit policies yet. Layered defaults apply until you add one.",
                  )}
                />
              ) : (
                policies.map((policy, index) => (
                  <div
                    key={policy.id}
                    data-testid="policy-card"
                    data-policy-id={policy.id}
                    data-effect={policy.effect}
                    className={cn(
                      "rounded-2xl border border-fill-divider bg-fill-primary p-3.5 shadow-sm backdrop-blur",
                      !policy.enabled && "opacity-60",
                    )}
                  >
                    <div className="flex flex-wrap items-start gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide",
                          effectBadge(policy.effect),
                        )}
                      >
                        {t(effectLabel(policy.effect))}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold text-text-primary">
                          {policy.name}
                        </p>
                        <p className="mt-0.5 break-all font-mono text-[11px] text-text-secondary">
                          {policyMatchSummary(policy)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("Move policy up")}
                          data-testid="policy-move-up"
                          disabled={busy || index === 0}
                          onClick={() => void handleMove(index, -1)}
                          className="size-7"
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("Move policy down")}
                          data-testid="policy-move-down"
                          disabled={busy || index === policies.length - 1}
                          onClick={() => void handleMove(index, 1)}
                          className="size-7"
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("Edit policy")}
                          data-testid="policy-edit"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(policy.id);
                            setForm(policyToForm(policy));
                            setNotice(null);
                          }}
                          className="size-7"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("Delete policy")}
                          data-testid="policy-delete"
                          disabled={busy}
                          onClick={() => void handleDelete(policy)}
                          className="size-7 text-text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-text-tertiary">
                      <span>{t("Priority order #{order}", { order: index + 1 })}</span>
                      <button
                        type="button"
                        data-testid="policy-toggle-enabled"
                        disabled={busy}
                        onClick={() => void handleToggleEnabled(policy)}
                        className="rounded-full border border-fill-divider px-2 py-0.5 text-[10px] font-medium text-text-secondary transition hover:bg-fill-secondary"
                      >
                        {t(policy.enabled ? "Enabled" : "Disabled")}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section aria-labelledby="audit-heading">
            <h2
              id="audit-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
            >
              {t("Audit log")}
            </h2>

            <form
              onSubmit={handleApplyFilters}
              className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
            >
              <div className="flex items-center gap-2 text-[12px] font-medium text-text-secondary">
                <Filter className="size-3.5 text-text-tertiary" />
                {t("Filters")}
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Decision")}
                  </span>
                  <Select
                    data-testid="audit-filter-decision"
                    aria-label={t("Audit decision filter")}
                    value={filters.decision}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        decision: event.target.value,
                      }))
                    }
                    className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent"
                  >
                    <option value="">{t("All decisions")}</option>
                    <option value="allow">{t("Allow")}</option>
                    <option value="ask">{t("Ask")}</option>
                    <option value="deny">{t("Deny")}</option>
                  </Select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Target")}
                  </span>
                  <Input
                    data-testid="audit-filter-target"
                    aria-label={t("Audit target filter")}
                    value={filters.target}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        target: event.target.value,
                      }))
                    }
                    placeholder={t("gmail or example.com")}
                    className="h-9 rounded-xl font-mono text-[12px]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                    {t("Source Run")}
                  </span>
                  <Input
                    data-testid="audit-filter-run"
                    aria-label={t("Audit run filter")}
                    value={filters.runId}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        runId: event.target.value,
                      }))
                    }
                    placeholder={t("Run id")}
                    className="h-9 rounded-xl font-mono text-[12px]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                      {t("From")}
                    </span>
                    <Input
                      data-testid="audit-filter-from"
                      aria-label={t("Audit from filter")}
                      value={filters.from}
                      onChange={(event) =>
                        setFilters((current) => ({
                          ...current,
                          from: event.target.value,
                        }))
                      }
                      placeholder={t("ISO time")}
                      className="h-9 rounded-xl text-[11.5px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-text-secondary">
                      {t("To")}
                    </span>
                    <Input
                      data-testid="audit-filter-to"
                      aria-label={t("Audit to filter")}
                      value={filters.to}
                      onChange={(event) =>
                        setFilters((current) => ({
                          ...current,
                          to: event.target.value,
                        }))
                      }
                      placeholder={t("ISO time")}
                      className="h-9 rounded-xl text-[11.5px]"
                    />
                  </label>
                </div>
              </div>
              <Button
                type="submit"
                size="sm"
                data-testid="audit-apply-filters"
                className="mt-3 h-8 rounded-lg"
              >
                {t("Apply filters")}
              </Button>
            </form>

            <div className="mt-3 flex items-center justify-between text-[11px] text-text-tertiary">
              <span data-testid="audit-total">
                {t("{count} entry", { count: audit?.total ?? 0 })}
              </span>
              <span>{t("Append-only")}</span>
            </div>

            <div data-testid="audit-list" className="mt-2 flex flex-col gap-2">
              {audit?.entries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-fill-divider px-4 py-5 text-[12.5px] text-text-tertiary">
                  {t("No audit entries match these filters.")}
                </div>
              ) : (
                (audit?.entries ?? []).map((entry) => (
                  <article
                    key={entry.id}
                    data-testid="audit-entry"
                    data-decision={entry.decision}
                    data-target={entry.target}
                    data-run-id={entry.runId ?? ""}
                    className="rounded-2xl border border-fill-divider bg-fill-primary p-3 shadow-sm backdrop-blur"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase",
                          effectBadge(entry.decision),
                        )}
                      >
                        {t(effectLabel(entry.decision))}
                      </span>
                      <span className="break-all font-mono text-[11.5px] text-text-secondary">
                        {entry.actionKind}:{entry.target} {entry.method}
                        {entry.path ?? ""}
                      </span>
                      <span className="ml-auto text-[10.5px] text-text-tertiary">
                        {new Date(entry.createdAt).toLocaleString(localeCode())}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-text-secondary">
                      {sentinelReasonText(entry, t)}
                      {entry.policyName ? ` · ${t("policy")} "${entry.policyName}"` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-text-tertiary">
                      <span>
                        {t("Run")} {entry.runId ?? "—"}
                      </span>
                      {entry.approvalId ? (
                        <span>
                          {t("Approval")}: {t(entry.approvalStatus ?? "pending")}
                          {entry.approvalFeedback ? ` (${entry.approvalFeedback})` : ""}
                        </span>
                      ) : null}
                    </div>
                    <pre className="muse-scrollbar mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-fill-secondary px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-text-secondary">
                      {JSON.stringify(entry.params)}
                    </pre>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
