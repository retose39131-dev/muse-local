import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Filter,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  ApprovalDecisionRequest,
  ApprovalDto,
  AuditLogListResponse,
  PolicyDto,
  PolicyEffect,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import {  translateError, useI18n, localeCode  } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { ApprovalCard } from "../approval-card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

interface PolicyFormState {
  name: string;
  effect: PolicyEffect;
  connector: string;
  action: string;
  host: string;
  method: string;
  path: string;
  description: string;
  enabled: boolean;
}

const EMPTY_FORM: PolicyFormState = {
  name: "",
  effect: "ask",
  connector: "",
  action: "",
  host: "",
  method: "",
  path: "",
  description: "",
  enabled: true,
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function effectBadge(effect: PolicyEffect): string {
  switch (effect) {
    case "allow":
      return "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300";
    case "deny":
      return "border-red-200/80 bg-red-50 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300";
    case "ask":
      return "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300";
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
  if (policy.connector) parts.push(`connector=${policy.connector}`);
  if (policy.action) parts.push(`action=${policy.action}`);
  if (policy.host) parts.push(`host=${policy.host}`);
  if (policy.method) parts.push(`method=${policy.method}`);
  if (policy.path) parts.push(`path=${policy.path}`);
  return parts.join(" · ");
}

function toForm(policy: PolicyDto): PolicyFormState {
  return {
    name: policy.name,
    effect: policy.effect,
    connector: policy.connector ?? "",
    action: policy.action ?? "",
    host: policy.host ?? "",
    method: policy.method ?? "",
    path: policy.path ?? "",
    description: policy.description ?? "",
    enabled: policy.enabled,
  };
}

export function SentinelView() {
  const { t } = useI18n();
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [audit, setAudit] = useState<AuditLogListResponse | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalDto[]>([]);
  const [approvalPendingId, setApprovalPendingId] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [form, setForm] = useState<PolicyFormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({
    decision: "",
    target: "",
    runId: "",
    from: "",
    to: "",
  });

  const loadAudit = useCallback(async (nextFilters = filters) => {
    try {
      const result = await api.sentinelAudit({
        decision: nextFilters.decision,
        target: nextFilters.target.trim(),
        runId: nextFilters.runId.trim(),
        from: nextFilters.from.trim(),
        to: nextFilters.to.trim(),
      });
      setAudit(result);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, [filters]);

  const loadPolicies = useCallback(async () => {
    try {
      const result = await api.sentinelPolicies();
      setPolicies(result.policies);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [policyResult, auditResult, approvalResult] = await Promise.all([
          api.sentinelPolicies(),
          api.sentinelAudit(),
          api.approvals({ status: "pending" }),
        ]);
        if (cancelled) return;
        setPolicies(policyResult.policies);
        setAudit(auditResult);
        setPendingApprovals(approvalResult.approvals);
      } catch (error) {
        if (cancelled) return;
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const payload = {
      name: form.name.trim(),
      effect: form.effect,
      connector: form.connector.trim() || null,
      action: form.action.trim() || null,
      host: form.host.trim() || null,
      method: form.method.trim() || null,
      path: form.path.trim() || null,
      description: form.description.trim() || null,
      enabled: form.enabled,
    };
    try {
      if (editingId) {
        const result = await api.updatePolicy(editingId, payload);
        setPolicies((current) =>
          current.map((policy) =>
            policy.id === editingId ? result.policy : policy,
          ),
        );
        setNotice({ kind: "ok", text: t("Policy \"{name}\" updated.", { name: result.policy.name }) });
      } else {
        const result = await api.createPolicy(payload);
        setPolicies((current) => [...current, result.policy]);
        setNotice({ kind: "ok", text: t("Policy \"{name}\" created.", { name: result.policy.name }) });
      }
      resetForm();
      await loadPolicies();
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (policy: PolicyDto) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.deletePolicy(policy.id);
      setPolicies((current) => current.filter((item) => item.id !== policy.id));
      if (editingId === policy.id) resetForm();
      setNotice({ kind: "ok", text: t("Policy \"{name}\" deleted.", { name: policy.name }) });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= policies.length || busy) return;
    const next = [...policies];
    const moved = next[index];
    const swapped = next[target];
    if (!moved || !swapped) return;
    next[index] = swapped;
    next[target] = moved;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.reorderPolicies(next.map((policy) => policy.id));
      setPolicies(result.policies);
      setNotice({ kind: "ok", text: t("Policy order updated.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async (policy: PolicyDto) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.updatePolicy(policy.id, {
        enabled: !policy.enabled,
      });
      setPolicies((current) =>
        current.map((item) =>
          item.id === policy.id ? result.policy : item,
        ),
      );
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyFilters = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await loadAudit(filters);
  };

  const handleDecideApproval = async (
    approvalId: string,
    request: ApprovalDecisionRequest,
  ): Promise<boolean> => {
    if (approvalPendingId) return false;
    setApprovalPendingId(approvalId);
    setNotice(null);
    try {
      const result = await api.decideApproval(approvalId, request);
      setPendingApprovals((current) =>
        current.filter((approval) => approval.id !== approvalId),
      );
      setNotice({
        kind: "ok",
        text: t("Approval {status} for {target}.", {
          status: t(result.approval.status),
          target: result.approval.target,
        }),
      });
      await loadAudit();
      return true;
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
      return false;
    } finally {
      setApprovalPendingId(null);
    }
  };

  return (
    <div className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-gradient-to-br from-violet-200/35 via-fuchsia-100/20 to-transparent blur-3xl dark:from-violet-700/12 dark:via-fuchsia-800/8" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-5xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-zinc-200/80 bg-white text-zinc-700 shadow-sm dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">
              {t("Security authority")}
            </p>
            <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[34px] dark:text-white">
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
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t("Refresh")}
          </Button>
        </div>
        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-zinc-500 dark:text-zinc-400">
          {t("Policy rules and the immutable outbound audit stream. Explicit Deny beats Allow/Ask; the most specific rule wins before layered defaults.")}
        </p>

        {notice ? (
          <p
            role="status"
            data-testid="sentinel-notice"
            className={cn(
              "mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
              notice.kind === "ok"
                ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            {t(notice.text)}
          </p>
        ) : null}

        {pendingApprovals.length > 0 ? (
          <section
            aria-labelledby="pending-approvals-heading"
            data-testid="sentinel-pending-approvals"
            className="mt-6"
          >
            <h2
              id="pending-approvals-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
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

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <section aria-labelledby="policies-heading">
            <h2
              id="policies-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
            >
              {t("Policies")}
            </h2>

            <form
              data-testid="sentinel-policy-form"
              onSubmit={handleSubmit}
              className="mt-3 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
            >
              <div className="flex items-center gap-2">
                <Plus className="h-3.5 w-3.5 text-zinc-400" />
                <h3 className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100">
                  {t(editingId ? "Edit policy" : "New policy")}
                </h3>
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    {t("Effect")}
                  </span>
                  <select
                    data-testid="policy-effect-select"
                    aria-label={t("Policy effect")}
                    value={form.effect}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        effect: event.target.value as PolicyEffect,
                      }))
                    }
                    className="flex h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    <option value="allow">{t("Allow")}</option>
                    <option value="ask">{t("Ask")}</option>
                    <option value="deny">{t("Deny")}</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                    <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                    <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
              <p className="mt-2 text-[10.5px] text-zinc-400 dark:text-zinc-500">
                {t("Provide at least one match field. Wildcards like /api/* are supported for paths.")}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        enabled: event.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 accent-violet-600"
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

            <div
              data-testid="policy-list"
              className="mt-4 flex flex-col gap-2.5"
            >
              {loading ? (
                <p className="text-xs text-zinc-400">{t("Loading policies…")}</p>
              ) : policies.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-200 px-4 py-5 text-[12.5px] text-zinc-400 dark:border-white/10 dark:text-zinc-500">
                  {t("No explicit policies yet. Layered defaults apply until you add one.")}
                </div>
              ) : (
                policies.map((policy, index) => (
                  <div
                    key={policy.id}
                    data-testid="policy-card"
                    data-policy-id={policy.id}
                    data-effect={policy.effect}
                    className={cn(
                      "rounded-2xl border border-zinc-200/80 bg-white/75 p-3.5 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]",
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
                        <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                          {policy.name}
                        </p>
                        <p className="mt-0.5 break-all font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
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
                          className="h-7 w-7"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("Move policy down")}
                          data-testid="policy-move-down"
                          disabled={busy || index === policies.length - 1}
                          onClick={() => void handleMove(index, 1)}
                          className="h-7 w-7"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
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
                            setForm(toForm(policy));
                            setNotice(null);
                          }}
                          className="h-7 w-7"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("Delete policy")}
                          data-testid="policy-delete"
                          disabled={busy}
                          onClick={() => void handleDelete(policy)}
                          className="h-7 w-7 text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-zinc-400 dark:text-zinc-500">
                      <span>{t("Priority order #{order}", { order: index + 1 })}</span>
                      <button
                        type="button"
                        data-testid="policy-toggle-enabled"
                        disabled={busy}
                        onClick={() => void handleToggleEnabled(policy)}
                        className="rounded-full border border-zinc-200 px-2 py-0.5 text-[10px] font-medium text-zinc-500 transition hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.05]"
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
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
            >
              {t("Audit log")}
            </h2>

            <form
              onSubmit={handleApplyFilters}
              className="mt-3 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
            >
              <div className="flex items-center gap-2 text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                <Filter className="h-3.5 w-3.5 text-zinc-400" />
                {t("Filters")}
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    {t("Decision")}
                  </span>
                  <select
                    data-testid="audit-filter-decision"
                    aria-label={t("Audit decision filter")}
                    value={filters.decision}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        decision: event.target.value,
                      }))
                    }
                    className="flex h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-violet-400 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    <option value="">{t("All decisions")}</option>
                    <option value="allow">{t("Allow")}</option>
                    <option value="ask">{t("Ask")}</option>
                    <option value="deny">{t("Deny")}</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                  <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                    <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                    <span className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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

            <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-400 dark:text-zinc-500">
              <span data-testid="audit-total">
                {t("{count} entry", { count: audit?.total ?? 0 })}
              </span>
              <span>{t("Append-only")}</span>
            </div>

            <div
              data-testid="audit-list"
              className="mt-2 flex flex-col gap-2"
            >
              {audit?.entries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-200 px-4 py-5 text-[12.5px] text-zinc-400 dark:border-white/10 dark:text-zinc-500">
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
                    className="rounded-2xl border border-zinc-200/80 bg-white/75 p-3 shadow-sm backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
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
                      <span className="break-all font-mono text-[11.5px] text-zinc-700 dark:text-zinc-200">
                        {entry.actionKind}:{entry.target} {entry.method}
                        {entry.path ?? ""}
                      </span>
                      <span className="ml-auto text-[10.5px] text-zinc-400 dark:text-zinc-500">
                        {new Date(entry.createdAt).toLocaleString(localeCode())}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      {t(entry.reason)}
                      {entry.policyName ? ` · ${t("policy")} "${entry.policyName}"` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-zinc-400 dark:text-zinc-500">
                      <span>{t("Run")} {entry.runId ?? "—"}</span>
                      {entry.approvalId ? (
                        <span>
                          {t("Approval")}: {t(entry.approvalStatus ?? "pending")}
                          {entry.approvalFeedback
                            ? ` (${entry.approvalFeedback})`
                            : ""}
                        </span>
                      ) : null}
                    </div>
                    <pre className="muse-scrollbar mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-50 px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-zinc-600 dark:bg-white/[0.03] dark:text-zinc-300">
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
