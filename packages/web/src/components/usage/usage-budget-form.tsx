import type { FormEvent } from "react";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { UsageBudgetForm as SharedUsageBudgetForm } from "../settings/usage-budget-form";

export interface UsageBudgetFormProps {
  draft: UsageBudgetDraft;
  saving: boolean;
  onDraftChange: (draft: UsageBudgetDraft) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onRefresh: () => void;
}

/** Presentational hard budget threshold form delegating to the shared UsageBudgetForm. */
export function UsageBudgetForm({
  draft,
  saving,
  onDraftChange,
  onSubmit,
  onRefresh,
}: UsageBudgetFormProps) {
  return (
    <SharedUsageBudgetForm
      variant="card"
      draft={draft}
      saving={saving}
      onDraftChange={onDraftChange}
      onSaveBudgets={onSubmit}
      onRefresh={onRefresh}
    />
  );
}
