import { Plus } from "lucide-react";
import {
  CUSTOM_PROVIDER_PROTOCOLS,
  type CustomProviderProtocol,
} from "@muse/shared";
import type { ModelProvidersController } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldGroup, FieldLabel, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";

export const CUSTOM_PROVIDER_PROTOCOL_LABELS: Record<
  CustomProviderProtocol,
  string
> = {
  "openai-compatible": "OpenAI compatible",
  "anthropic-compatible": "Anthropic compatible",
};

export function customProviderProtocolLabel(
  protocol?: string | null,
): string {
  return protocol === "anthropic-compatible"
    ? CUSTOM_PROVIDER_PROTOCOL_LABELS["anthropic-compatible"]
    : CUSTOM_PROVIDER_PROTOCOL_LABELS["openai-compatible"];
}

export type CustomProviderFormProps = Pick<
  ModelProvidersController,
  | "editingProviderId"
  | "customName"
  | "setCustomName"
  | "customProtocol"
  | "setCustomProtocol"
  | "customBaseUrl"
  | "setCustomBaseUrl"
  | "customApiKey"
  | "setCustomApiKey"
  | "customHeaders"
  | "setCustomHeaders"
  | "editingHeaderNames"
  | "clearCustomHeaders"
  | "setClearCustomHeaders"
  | "customBusy"
  | "resetCustomForm"
  | "handleCustomSubmit"
>;

/** Presentational create/edit form for custom cloud model providers. */
export function CustomProviderForm({
  editingProviderId,
  customName,
  setCustomName,
  customProtocol,
  setCustomProtocol,
  customBaseUrl,
  setCustomBaseUrl,
  customApiKey,
  setCustomApiKey,
  customHeaders,
  setCustomHeaders,
  editingHeaderNames,
  clearCustomHeaders,
  setClearCustomHeaders,
  customBusy,
  resetCustomForm,
  handleCustomSubmit,
}: CustomProviderFormProps) {
  const { t } = useI18n();
  const saving = customBusy === "save";
  const disabled = customBusy !== null;
  const clearHeadersDisabled = customHeaders.trim().length > 0 || disabled;

  return (
    <form
      data-testid="custom-provider-form"
      data-editing={editingProviderId ? "true" : "false"}
      aria-busy={saving}
      onSubmit={(event) => void handleCustomSubmit(event)}
      className="mt-3 rounded-2xl border border-fill-divider bg-bg-secondary p-4"
    >
      <div className="flex items-center gap-2">
        <Plus className="size-3.5 text-text-tertiary" />
        <h3 className="text-[13px] font-semibold text-text-primary">
          {t(editingProviderId ? "Edit custom provider" : "Add custom provider")}
        </h3>
        {editingProviderId ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="custom-provider-edit-cancel"
            disabled={disabled}
            onClick={resetCustomForm}
            className="ml-auto h-7 px-2 text-[11.5px] text-text-secondary hover:text-text-primary"
          >
            {t("Cancel")}
          </Button>
        ) : null}
      </div>
      <FieldGroup columns={2} className="mt-3">
        <FormField label={t("Provider name")} htmlFor="custom-provider-name">
          <Input
            id="custom-provider-name"
            data-testid="custom-provider-name"
            value={customName}
            disabled={disabled}
            onChange={(event) => setCustomName(event.target.value)}
            placeholder={t("e.g. My Gateway")}
            className="h-9 rounded-xl"
          />
        </FormField>
        <FormField label={t("Protocol")} htmlFor="custom-provider-protocol">
          <Select
            id="custom-provider-protocol"
            data-testid="custom-provider-protocol"
            value={customProtocol}
            disabled={disabled}
            onChange={(event) =>
              setCustomProtocol(event.target.value as CustomProviderProtocol)
            }
            className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
          >
            {CUSTOM_PROVIDER_PROTOCOLS.map((protocol) => (
              <option key={protocol} value={protocol}>
                {t(CUSTOM_PROVIDER_PROTOCOL_LABELS[protocol])}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label={t("Base URL")} htmlFor="custom-provider-base-url">
          <Input
            id="custom-provider-base-url"
            data-testid="custom-provider-base-url"
            value={customBaseUrl}
            disabled={disabled}
            onChange={(event) => setCustomBaseUrl(event.target.value)}
            placeholder="https://api.example.com/v1"
            className="h-9 rounded-xl font-mono text-[12.5px]"
          />
        </FormField>
        <FormField label={t("API key")} htmlFor="custom-provider-api-key">
          <Input
            id="custom-provider-api-key"
            data-testid="custom-provider-api-key"
            type="password"
            autoComplete="off"
            value={customApiKey}
            disabled={disabled}
            onChange={(event) => setCustomApiKey(event.target.value)}
            placeholder={
              editingProviderId
                ? t("Leave blank to keep the stored key")
                : "sk-…"
            }
            className="h-9 rounded-xl font-mono text-[12.5px]"
          />
        </FormField>
        <FormField
          label={t(
            "Extra headers (Name: Value per line or JSON, encrypted in Vault)",
          )}
          htmlFor="custom-provider-headers"
          className="sm:col-span-2"
        >
          <Textarea
            id="custom-provider-headers"
            data-testid="custom-provider-headers"
            rows={2}
            value={customHeaders}
            disabled={disabled}
            onChange={(event) => setCustomHeaders(event.target.value)}
            placeholder="X-Custom-Header: value"
            className="w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
          />
        </FormField>
      </FieldGroup>
      {editingProviderId && editingHeaderNames.length > 0 ? (
        <div className="mt-3 flex flex-col gap-1.5">
          <p className="text-[11.5px] text-text-secondary">
            {t(
              "Saved Vault headers: {headers} — leave blank to keep them.",
              { headers: editingHeaderNames.join(", ") },
            )}
          </p>
          <Field
            orientation="horizontal"
            disabled={clearHeadersDisabled}
            className="gap-1.5"
          >
            <Checkbox
              id="custom-provider-clear-headers"
              testId="custom-provider-clear-headers"
              checked={clearCustomHeaders}
              disabled={clearHeadersDisabled}
              onCheckedChange={setClearCustomHeaders}
              ariaLabel={t("Clear saved custom headers")}
            />
            <FieldLabel
              htmlFor="custom-provider-clear-headers"
              className={cn(
                "text-[11.5px] font-normal text-text-secondary",
                clearHeadersDisabled
                  ? "cursor-not-allowed opacity-60"
                  : "cursor-pointer",
              )}
            >
              {t("Clear saved custom headers")}
            </FieldLabel>
          </Field>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          data-testid="custom-provider-submit"
          aria-busy={saving}
          disabled={disabled}
          className="h-9 rounded-xl px-3.5"
        >
          {saving ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Plus data-icon="inline-start" />
          )}
          {t(editingProviderId ? "Save changes" : "Add provider")}
        </Button>
        <span className="text-[11px] text-text-tertiary">
          {t(
            "API keys and headers are encrypted in the Vault and never echoed back.",
          )}
        </span>
      </div>
    </form>
  );
}
