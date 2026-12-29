import type { FormEvent, RefObject } from "react";
import { Plus } from "lucide-react";
import type { PolicyEffect } from "@muse/shared";
import type { PolicyFormState } from "../../hooks/use-sentinel";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldGroup, FieldLabel, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";

export interface SentinelPolicyFormProps {
  form: PolicyFormState;
  editingId: string | null;
  busy: boolean;
  formRef: RefObject<HTMLFormElement | null>;
  onFormPatch: (patch: Partial<PolicyFormState>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onResetForm: () => void;
}

export function SentinelPolicyForm({
  form,
  editingId,
  busy,
  formRef,
  onFormPatch,
  onSubmit,
  onResetForm,
}: SentinelPolicyFormProps) {
  const { t } = useI18n();

  return (
    <Card variant="glass" asChild>
      <form
        ref={formRef}
        data-testid="sentinel-policy-form"
        aria-busy={busy}
        onSubmit={onSubmit}
        className="mt-3 p-4 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Plus aria-hidden="true" className="size-3.5 text-text-tertiary" />
          <h3 className="text-[12.5px] font-semibold text-text-primary">
            {t(editingId ? "Edit policy" : "New policy")}
          </h3>
        </div>
        <FieldGroup columns={2} className="mt-3 gap-2.5">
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
              variant="outline"
              id="policy-effect-select"
              data-testid="policy-effect-select"
              aria-label={t("Policy effect")}
              value={form.effect}
              onChange={(event) =>
                onFormPatch({ effect: event.target.value as PolicyEffect })
              }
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
          <FieldGroup columns={2} className="gap-2.5">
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
          <Field orientation="horizontal" className="gap-1.5">
            <Checkbox
              id="policy-enabled-input"
              testId="policy-enabled-checkbox"
              checked={form.enabled}
              onCheckedChange={(checked) => onFormPatch({ enabled: checked })}
              ariaLabel={t("Enabled")}
            />
            <FieldLabel
              htmlFor="policy-enabled-input"
              className="cursor-pointer text-[11.5px] font-normal text-text-secondary"
            >
              {t("Enabled")}
            </FieldLabel>
          </Field>
          <Button
            type="submit"
            size="sm"
            data-testid="policy-submit"
            aria-busy={busy}
            disabled={busy}
            className="ml-auto h-8 rounded-lg"
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {t(editingId ? "Update policy" : "Create policy")}
          </Button>
          {editingId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="policy-cancel-edit"
              disabled={busy}
              onClick={onResetForm}
              className="h-8 rounded-lg"
            >
              {t("Cancel")}
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
