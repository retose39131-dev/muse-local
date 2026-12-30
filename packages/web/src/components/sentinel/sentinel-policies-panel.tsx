import type { FormEvent, RefObject } from "react";
import type { PolicyDto } from "@muse/shared";
import type { PolicyFormState } from "../../hooks/use-sentinel";
import { useI18n } from "../../lib/i18n";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";
import { SentinelPolicyForm } from "./sentinel-policy-form";
import { SentinelPolicyRow } from "./sentinel-policy-row";

export interface SentinelPoliciesPanelProps {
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
}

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
}: SentinelPoliciesPanelProps) {
  const { t } = useI18n();

  return (
    <section aria-labelledby="policies-heading">
      <h2 id="policies-heading" className="text-subheadline-emphasized text-text-secondary">
        {t("Policies")}
      </h2>

      <SentinelPolicyForm
        form={form}
        editingId={editingId}
        busy={busy}
        formRef={formRef}
        onFormPatch={onFormPatch}
        onSubmit={onSubmit}
        onResetForm={onResetForm}
      />

      <div data-testid="policy-list" className="mt-4 flex flex-col gap-2.5">
        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <span className="sr-only">{t("Loading policies…")}</span>
            <Skeleton className="h-16 rounded-16" />
            <Skeleton className="h-16 rounded-16" />
          </div>
        ) : policies.length === 0 ? (
          <EmptyState
            description={t("No explicit policies yet. Layered defaults apply until you add one.")}
          />
        ) : (
          policies.map((policy, index) => (
            <SentinelPolicyRow
              key={policy.id}
              policy={policy}
              index={index}
              totalCount={policies.length}
              busy={busy}
              onEdit={onEdit}
              onDelete={onDelete}
              onMove={onMove}
              onToggleEnabled={onToggleEnabled}
            />
          ))
        )}
      </div>
    </section>
  );
}
