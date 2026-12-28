import {
  CheckCircle2,
  Cloud,
  Pencil,
  Plus,
  Route,
  Trash2,
} from "lucide-react";
import {
  CUSTOM_PROVIDER_PROTOCOLS,
  type CustomProviderProtocol,
  type ProviderStatus,
} from "@muse/shared";
import type { ModelProvidersController } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldLabel, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";

const PROTOCOL_LABELS: Record<CustomProviderProtocol, string> = {
  "openai-compatible": "OpenAI compatible",
  "anthropic-compatible": "Anthropic compatible",
};

export type CustomProvidersPanelProps = Pick<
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
  | "modelDrafts"
  | "setModelDrafts"
  | "resetCustomForm"
  | "beginEditCustom"
  | "handleCustomSubmit"
  | "handleCustomTest"
  | "handleCustomFetchModels"
  | "handleCustomDelete"
  | "handleAddModel"
  | "handleRemoveModel"
> & {
  customProviders: ProviderStatus[];
};

export function CustomProvidersPanel({
  customProviders,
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
  modelDrafts,
  setModelDrafts,
  resetCustomForm,
  beginEditCustom,
  handleCustomSubmit,
  handleCustomTest,
  handleCustomFetchModels,
  handleCustomDelete,
  handleAddModel,
  handleRemoveModel,
}: CustomProvidersPanelProps) {
  const { t } = useI18n();
  return (
        <section
          data-testid="custom-providers-section"
          className="mt-10"
          aria-labelledby="custom-providers-heading"
        >
          <div className="flex items-center gap-2">
            <Cloud className="size-4 text-text-tertiary" />
            <h2
              id="custom-providers-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary"
            >
              {t("Custom cloud providers")}
            </h2>
          </div>
          <p className="mt-2 max-w-2xl text-[12.5px] leading-6 text-text-secondary">
            {t(
              "Add any OpenAI-compatible or Anthropic-compatible endpoint with its own Base URL, API key, optional headers and arbitrary model IDs. Fetched or manually added models become available to every model role.",
            )}
          </p>

          <form
            data-testid="custom-provider-form"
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
                  onClick={resetCustomForm}
                  className="ml-auto h-7 px-2 text-[11.5px] text-text-secondary hover:text-text-primary"
                >
                  {t("Cancel")}
                </Button>
              ) : null}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <FormField label={t("Provider name")} htmlFor="custom-provider-name">
                <Input
                  id="custom-provider-name"
                  data-testid="custom-provider-name"
                  value={customName}
                  disabled={customBusy !== null}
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
                  disabled={customBusy !== null}
                  onChange={(event) =>
                    setCustomProtocol(event.target.value as CustomProviderProtocol)
                  }
                  className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
                >
                  {CUSTOM_PROVIDER_PROTOCOLS.map((protocol) => (
                    <option key={protocol} value={protocol}>
                      {t(PROTOCOL_LABELS[protocol])}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label={t("Base URL")} htmlFor="custom-provider-base-url">
                <Input
                  id="custom-provider-base-url"
                  data-testid="custom-provider-base-url"
                  value={customBaseUrl}
                  disabled={customBusy !== null}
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
                  disabled={customBusy !== null}
                  onChange={(event) => setCustomApiKey(event.target.value)}
                  placeholder={editingProviderId ? t("Leave blank to keep the stored key") : "sk-…"}
                  className="h-9 rounded-xl font-mono text-[12.5px]"
                />
              </FormField>
              <FormField
                label={t("Extra headers (Name: Value per line or JSON, encrypted in Vault)")}
                htmlFor="custom-provider-headers"
                className="sm:col-span-2"
              >
                <Textarea
                  id="custom-provider-headers"
                  data-testid="custom-provider-headers"
                  rows={2}
                  value={customHeaders}
                  disabled={customBusy !== null}
                  onChange={(event) => setCustomHeaders(event.target.value)}
                  placeholder="X-Custom-Header: value"
                  className="w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
                />
              </FormField>
            </div>
            {editingProviderId && editingHeaderNames.length > 0 ? (() => {
              const clearHeadersDisabled =
                customHeaders.trim().length > 0 || customBusy !== null;
              return (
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
              );
            })() : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                data-testid="custom-provider-submit"
                disabled={customBusy !== null}
                className="h-9 rounded-xl px-3.5"
              >
                {customBusy === "save" ? (
                  <Spinner size="sm" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                {t(editingProviderId ? "Save changes" : "Add provider")}
              </Button>
              <span className="text-[11px] text-text-tertiary">
                {t("API keys and headers are encrypted in the Vault and never echoed back.")}
              </span>
            </div>
          </form>

          <div data-testid="custom-provider-list" className="mt-4 flex flex-col gap-3">
            {customProviders.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-fill-divider px-4 py-5 text-center text-[12px] text-text-tertiary">
                {t(
                  "No custom providers yet. Add an OpenAI or Anthropic compatible endpoint above.",
                )}
              </p>
            ) : (
              customProviders.map((provider) => {
                const busy = customBusy?.endsWith(`:${provider.id}`) ?? false;
                return (
                  <article
                    key={provider.id}
                    data-testid="custom-provider-card"
                    data-provider-id={provider.id}
                    data-configured={provider.configured ? "true" : "false"}
                    className="rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start gap-2">
                      <span className="inline-flex size-9 items-center justify-center rounded-xl bg-fill-secondary text-text-secondary">
                        <Cloud className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[14px] font-semibold text-text-primary">
                            {provider.label}
                          </h3>
                          <Badge tone="neutral" framed className="px-2 py-0.5 text-[10px]">
                            {t(
                              PROTOCOL_LABELS[
                                provider.protocol === "anthropic-compatible"
                                  ? "anthropic-compatible"
                                  : "openai-compatible"
                              ],
                            )}
                          </Badge>
                          <Badge
                            tone={provider.configured ? "success" : "warning"}
                            framed
                            className="gap-1.5 px-2 py-0.5 text-[10px]"
                          >
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                provider.configured ? "bg-text-success" : "bg-text-warning",
                              )}
                            />
                            {t(provider.configured ? "Configured" : "Not configured")}
                          </Badge>
                        </div>
                        <p className="mt-1 break-all font-mono text-[11.5px] text-text-secondary">
                          {provider.baseUrl}
                        </p>
                        <p
                          data-testid="custom-provider-mask"
                          className="mt-1 font-mono text-[11px] text-text-tertiary"
                        >
                          {provider.keyMasked ?? t("No key stored")}
                          {provider.headerNames.length > 0
                            ? ` · ${t("Vault headers:")} ${provider.headerNames.join(", ")}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="custom-provider-test"
                          disabled={busy || customBusy !== null}
                          onClick={() => void handleCustomTest(provider)}
                          className="h-8 rounded-lg border-fill-divider bg-fill-primary px-2.5 text-[11px]"
                        >
                          {customBusy === `test:${provider.id}` ? (
                            <Spinner size="xs" />
                          ) : (
                            <CheckCircle2 className="size-3.5" />
                          )}
                          {t("Test")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid="custom-provider-fetch-models"
                          disabled={busy || customBusy !== null}
                          onClick={() => void handleCustomFetchModels(provider)}
                          className="h-8 rounded-lg border-fill-divider bg-fill-primary px-2.5 text-[11px]"
                        >
                          {customBusy === `fetch:${provider.id}` ? (
                            <Spinner size="xs" />
                          ) : (
                            <Route className="size-3.5" />
                          )}
                          {t("Fetch models")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid="custom-provider-edit"
                          disabled={customBusy !== null}
                          onClick={() => beginEditCustom(provider)}
                          className="h-8 rounded-lg px-2 text-[11px]"
                        >
                          <Pencil className="size-3.5" />
                          {t("Edit")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid="custom-provider-delete"
                          disabled={busy || customBusy !== null}
                          onClick={() => void handleCustomDelete(provider)}
                          className="h-8 rounded-lg px-2 text-[11px] text-text-destructive hover:text-text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                          {t("Delete")}
                        </Button>
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl border border-fill-divider bg-bg-secondary p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11.5px] font-medium text-text-secondary">
                          {t("Model IDs")}
                        </span>
                        <span className="text-[10.5px] text-text-tertiary">
                          {provider.models.length} {t("available")}
                        </span>
                        <div className="ml-auto flex items-center gap-1.5">
                          <Input
                            data-testid="custom-provider-model-input"
                            value={modelDrafts[provider.id] ?? ""}
                            disabled={customBusy !== null}
                            onChange={(event) =>
                              setModelDrafts((current) => ({
                                ...current,
                                [provider.id]: event.target.value,
                              }))
                            }
                            placeholder={t("Arbitrary model ID")}
                            className="h-8 w-44 rounded-lg bg-fill-primary font-mono text-[11.5px]"
                          />
                          <Button
                            type="button"
                            size="sm"
                            data-testid="custom-provider-model-add"
                            disabled={
                              customBusy !== null || !(modelDrafts[provider.id] ?? "").trim()
                            }
                            onClick={() => void handleAddModel(provider)}
                            className="h-8 rounded-lg px-2.5 text-[11px]"
                          >
                            <Plus className="size-3.5" />
                            {t("Add")}
                          </Button>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {provider.models.length === 0 ? (
                          <span className="text-[11px] text-text-tertiary">
                            {t("No models yet. Fetch models or add a model ID manually.")}
                          </span>
                        ) : (
                          provider.models.map((model) => (
                            <Badge
                              key={model}
                              data-testid="custom-provider-model"
                              tone="outline"
                              className="gap-1 px-2.5 py-1 font-mono text-[11px] text-text-primary"
                            >
                              {model}
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                data-testid="custom-provider-model-remove"
                                aria-label={`${t("Remove")} ${model}`}
                                disabled={customBusy !== null}
                                onClick={() => void handleRemoveModel(provider, model)}
                                className="size-4 p-0 text-text-tertiary hover:bg-transparent hover:text-text-destructive"
                              >
                                ×
                              </Button>
                            </Badge>
                          ))
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>
  );
}
