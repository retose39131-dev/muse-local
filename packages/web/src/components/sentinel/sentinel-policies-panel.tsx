import type { FormEvent, RefObject } from "react";
import {
  ArrowDown,
  ArrowUp,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { PolicyDto, PolicyEffect } from "@muse/shared";
import type { PolicyFormState } from "../../hooks/use-sentinel";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import {
  effectBadge,
  sentinelEffectLabel,
  policyMatchSummary,
} from "./sentinel-view-model";

export function SentinelPoliciesPanel({
  policies,
  loading,
  form,
  editingId,
  busy,
  formRef,
  onFormPatch,
  onSubmit,
  onResetForm,
  onEdit,
  onDelete,
  onMove,
  onToggleEnabled,
}: {
  policies: PolicyDto[];
  loading: boolean;
  form: PolicyFormState;
  editingId: string | null;
  busy: boolean;
  formRef: RefObject<HTMLFormElement | null>;
  onFormPatch: (patch: Partial<PolicyFormState>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onResetForm: () => void;
  onEdit: (policy: PolicyDto) => void;
  onDelete: (policy: PolicyDto) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onToggleEnabled: (policy: PolicyDto) => void;
}) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="policies-heading">
      <h2
        id="policies-heading"
        className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
      >
        {t("Policies")}
      </h2>

      <form
        ref={formRef}
        data-testid="sentinel-policy-form"
        onSubmit={onSubmit}
        className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
      >
        <div className="flex items-center gap-2">
          <Plus className="size-3.5 text-text-tertiary" />
          <h3 className="text-[12.5px] font-semibold text-text-primary">
            {t(editingId ? "Edit policy" : "New policy")}
          </h3>
        </div>
        <FieldGroup className="mt-3 grid gap-2.5 sm:grid-cols-2">
          <FormField label={t("Name")} htmlFor="policy-name-input">
            <Input
              id="policy-name-input"
              data-testid="policy-name-input"
              aria-label={t("Policy name")}
              value={form.name}
              onChange={(event) => onFormPatch({ name: event.target.value })}
              placeholder={t("Ask before sending Gmail")}
              className="h-9 rounded-xl"
            />
          </FormField>
          <FormField label={t("Effect")} htmlFor="policy-effect-select">
            <Select
              id="policy-effect-select"
              data-testid="policy-effect-select"
              aria-label={t("Policy effect")}
              value={form.effect}
              onChange={(event) =>
                onFormPatch({ effect: event.target.value as PolicyEffect })
              }
              className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
            >
              <option value="allow">{t("Allow")}</option>
              <option value="ask">{t("Ask")}</option>
              <option value="deny">{t("Deny")}</option>
            </Select>
          </FormField>
          <FormField label={t("Target")} htmlFor="policy-target-input">
            <Input
              id="policy-target-input"
              data-testid="policy-target-input"
              aria-label={t("Policy target")}
              value={form.target}
              onChange={(event) => onFormPatch({ target: event.target.value })}
              placeholder="sandbox / routine / gmail"
              className="h-9 rounded-xl font-mono text-[12.5px]"
            />
          </FormField>
          <FormField label={t("Connector")} htmlFor="policy-connector-input">
            <Input
              id="policy-connector-input"
              data-testid="policy-connector-input"
              aria-label={t("Policy connector")}
              value={form.connector}
              onChange={(event) => onFormPatch({ connector: event.target.value })}
              placeholder="gmail"
              className="h-9 rounded-xl font-mono text-[12.5px]"
            />
          </FormField>
          <FormField label={t("Action")} htmlFor="policy-action-input">
            <Input
              id="policy-action-input"
              data-testid="policy-action-input"
              aria-label={t("Policy action")}
              value={form.action}
              onChange={(event) => onFormPatch({ action: event.target.value })}
              placeholder="send_email"
              className="h-9 rounded-xl font-mono text-[12.5px]"
            />
          </FormField>
          <FormField label={t("Host")} htmlFor="policy-host-input">
            <Input
              id="policy-host-input"
              data-testid="policy-host-input"
              aria-label={t("Policy host")}
              value={form.host}
              onChange={(event) => onFormPatch({ host: event.target.value })}
              placeholder="example.com"
              className="h-9 rounded-xl font-mono text-[12.5px]"
            />
          </FormField>
          <FieldGroup className="grid grid-cols-2 gap-2.5">
            <FormField label={t("Method")} htmlFor="policy-method-input">
              <Input
                id="policy-method-input"
                data-testid="policy-method-input"
                aria-label={t("Policy method")}
                value={form.method}
                onChange={(event) => onFormPatch({ method: event.target.value })}
                placeholder="POST"
                className="h-9 rounded-xl font-mono text-[12.5px]"
              />
            </FormField>
            <FormField label={t("Path")} htmlFor="policy-path-input">
              <Input
                id="policy-path-input"
                data-testid="policy-path-input"
                aria-label={t("Policy path")}
                value={form.path}
                onChange={(event) => onFormPatch({ path: event.target.value })}
                placeholder="/submit"
                className="h-9 rounded-xl font-mono text-[12.5px]"
              />
            </FormField>
          </FieldGroup>
        </FieldGroup>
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
              onChange={(event) => onFormPatch({ enabled: event.target.checked })}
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
              onClick={onResetForm}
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
                  {t(sentinelEffectLabel(policy.effect))}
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
                    onClick={() => onMove(index, -1)}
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
                    onClick={() => onMove(index, 1)}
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
                    onClick={() => onEdit(policy)}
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
                    onClick={() => onDelete(policy)}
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
                  onClick={() => onToggleEnabled(policy)}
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
  );
}
