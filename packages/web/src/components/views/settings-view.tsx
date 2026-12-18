import { AlertBanner } from "../ui/alert-banner";
import { Textarea } from "../ui/textarea";
import { Select } from "../ui/select";
import {
  Brain,
  Check,
  CheckCircle2,
  Cloud,
  Eye,
  Globe2,
  KeyRound,
  Moon,
  Pencil,
  Plus,
  Route,
  ShieldCheck,
  Sun,
  Trash2,
} from "lucide-react";
import {
  CUSTOM_PROVIDER_PROTOCOLS,
  MODEL_ROLES,
  MODEL_ROLE_LABELS,
  type CustomProviderProtocol,
  type ModelRole,
} from "@muse/shared";
import { useModelProviders } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import type { Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { MemorySettingsPanel } from "./memory-settings-panel";
import { NotificationSettingsPanel } from "./notification-settings-panel";
import { PasskeySettingsPanel } from "./passkey-settings-panel";
import { SandboxResetPanel } from "./sandbox-reset-panel";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { FormField } from "../ui/form-field";

const ROLE_ICONS: Record<ModelRole, typeof Brain> = {
  reasoning: Route,
  vision: Eye,
  memory: Brain,
};

const PROTOCOL_LABELS: Record<CustomProviderProtocol, string> = {
  "openai-compatible": "OpenAI compatible",
  "anthropic-compatible": "Anthropic compatible",
};

interface SettingsViewProps {
  theme?: Theme;
  onSetTheme?: (theme: Theme) => void;
  embedded?: boolean;
  modelsOnly?: boolean;
}

export function SettingsView({
  theme,
  onSetTheme,
  embedded = false,
  modelsOnly = false,
}: SettingsViewProps) {
  const { t, locale } = useI18n();
  const {
    settings,
    routeDrafts,
    setRouteDrafts,
    customModelDrafts,
    setCustomModelDrafts,
    keyDrafts,
    setKeyDrafts,
    loading,
    busyProvider,
    busyRoute,
    notice,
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
    customBusy,
    modelDrafts,
    setModelDrafts,
    handleLocale,
    handleSaveKey,
    handleDeleteKey,
    handleSaveRoute,
    resetCustomForm,
    beginEditCustom,
    handleCustomSubmit,
    handleCustomTest,
    handleCustomFetchModels,
    handleCustomDelete,
    handleAddModel,
    handleRemoveModel,
  } = useModelProviders();

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-sm text-zinc-500 sm:px-8">
        <span className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-800" />
        {t("Loading model settings…")}
      </div>
    );
  }

  if (!settings || !routeDrafts) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-16 sm:px-8">
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {notice?.text ?? t("Unable to load model settings.")}
        </div>
      </div>
    );
  }

  const builtinProviders = settings.providers.filter(
    (provider) => provider.kind === "builtin",
  );
  const customProviders = settings.providers.filter(
    (provider) => provider.kind === "custom",
  );
  const configuredCount = settings.providers.filter(
    (provider) => provider.configured,
  ).length;

  return (
    <div className={cn("relative", !embedded && "min-h-full bg-white dark:bg-[var(--bg-primary)]")}>
      <div
        className={cn(
          "relative mx-auto w-full",
          embedded
            ? "max-w-none"
            : "animate-fade-up max-w-4xl px-5 pb-20 pt-20 sm:px-8 sm:pt-24",
        )}
      >
        {!modelsOnly ? (
          <>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
          {t("Workspace Settings")}
        </p>
        <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-[var(--text-primary)] sm:text-[36px] dark:text-white">
          {t("Settings")}
        </h1>
        <p className="mt-3 max-w-2xl text-[14px] leading-7 text-zinc-500 dark:text-zinc-400">
          {t("Configure appearance, language, cloud model providers, routing, security and notifications. Provider keys are encrypted in the Vault and stay outside the Sandbox.")}
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/70 bg-emerald-50/80 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
            <ShieldCheck className="size-3.5" />
            {t("{configured} of {total} providers configured", {
              configured: configuredCount,
              total: settings.providers.length,
            })}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-[#f7f7f8] px-2.5 py-1 text-[11px] font-medium text-zinc-500">
            {t("Vault encrypted · never inside Sandbox")}
          </span>
        </div>
          </>
        ) : null}

        {notice ? (
        <AlertBanner tone={notice.kind} testId="settings-notice" className="mt-3">
          {notice.text}
        </AlertBanner>
      ) : null}

        {!modelsOnly ? (
        <section
          aria-labelledby="appearance-heading"
          className="mt-8 rounded-2xl border border-[var(--fill-divider)] bg-[#fafafa] p-4"
        >
          <h2
            id="appearance-heading"
            className="text-[13px] font-semibold text-[var(--text-primary)] dark:text-zinc-100"
          >
            {t("Appearance & language")}
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-[11.5px] font-medium text-zinc-500">
                {t("Appearance")}
              </p>
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  data-testid="settings-theme-light"
                  aria-pressed={theme !== "dark"}
                  onClick={() => onSetTheme?.("light")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-[12px] font-medium transition",
                    theme !== "dark"
                      ? "border-[var(--text-primary)] text-[var(--text-primary)] shadow-sm"
                      : "border-[var(--fill-divider)] text-zinc-500 hover:text-zinc-800",
                  )}
                >
                  <Sun className="size-3.5" />
                  {t("Light mode")}
                </button>
                <button
                  type="button"
                  data-testid="settings-theme-dark"
                  aria-pressed={theme === "dark"}
                  onClick={() => onSetTheme?.("dark")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-[12px] font-medium transition",
                    theme === "dark"
                      ? "border-[var(--text-primary)] text-[var(--text-primary)] shadow-sm"
                      : "border-[var(--fill-divider)] text-zinc-500 hover:text-zinc-800",
                  )}
                >
                  <Moon className="size-3.5" />
                  {t("Dark mode")}
                </button>
              </div>
            </div>
            <div>
              <p className="text-[11.5px] font-medium text-zinc-500">
                {t("Language")}
              </p>
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  data-testid="settings-language-zh"
                  aria-pressed={locale === "zh-CN"}
                  onClick={() => handleLocale("zh-CN")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-[12px] font-medium transition",
                    locale === "zh-CN"
                      ? "border-[var(--text-primary)] text-[var(--text-primary)] shadow-sm"
                      : "border-[var(--fill-divider)] text-zinc-500 hover:text-zinc-800",
                  )}
                >
                  <Globe2 className="size-3.5" />
                  {t("Chinese")}
                </button>
                <button
                  type="button"
                  data-testid="settings-language-en"
                  aria-pressed={locale === "en"}
                  onClick={() => handleLocale("en")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-[12px] font-medium transition",
                    locale === "en"
                      ? "border-[var(--text-primary)] text-[var(--text-primary)] shadow-sm"
                      : "border-[var(--fill-divider)] text-zinc-500 hover:text-zinc-800",
                  )}
                >
                  <Globe2 className="size-3.5" />
                  {t("English")}
                </button>
              </div>
            </div>
          </div>
        </section>
        ) : null}

        <section className="mt-9" aria-labelledby="provider-keys-heading">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-zinc-400" />
            <h2
              id="provider-keys-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.12em] text-zinc-500"
            >
              {t("Built-in provider API keys")}
            </h2>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {builtinProviders.map((provider) => {
              const busy = busyProvider === provider.id;
              return (
                <div
                  key={provider.id}
                  data-testid={`provider-card-${provider.id}`}
                  className="rounded-2xl border border-[var(--fill-divider)] bg-white p-4 shadow-[0_1px_2px_rgba(17,24,39,0.03)]"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="text-[14px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
                      {provider.label}
                    </h3>
                    <span
                      className={cn(
                        "ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                        provider.configured
                          ? "border-emerald-200/70 bg-emerald-50 text-emerald-700"
                          : "border-zinc-200 bg-zinc-50 text-zinc-500",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          provider.configured ? "bg-emerald-500" : "bg-zinc-400",
                        )}
                      />
                      {t(provider.configured ? "Configured" : "Not configured")}
                    </span>
                  </div>
                  <p
                    data-testid={`provider-mask-${provider.id}`}
                    className="mt-2 font-mono text-[12px] text-zinc-500"
                  >
                    {provider.keyMasked ?? t("No key stored")}
                  </p>
                  <div className="mt-3 flex flex-col gap-2">
                    <label
                      htmlFor={`provider-key-${provider.id}`}
                      className="sr-only"
                    >
                      {t("{provider} API key", { provider: provider.label })}
                    </label>
                    <Input
                      id={`provider-key-${provider.id}`}
                      aria-label={t("{provider} API key", {
                        provider: provider.label,
                      })}
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={keyDrafts[provider.id] ?? ""}
                      disabled={busy}
                      onChange={(event) =>
                        setKeyDrafts((current) => ({
                          ...current,
                          [provider.id]: event.target.value,
                        }))
                      }
                      placeholder={
                        provider.configured
                          ? t("Replace API key…")
                          : t("Paste {provider} API key", {
                              provider: provider.label,
                            })
                      }
                      className="h-10 rounded-xl font-mono text-[13px]"
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleSaveKey(provider.id)}
                        className="h-8 rounded-lg"
                      >
                        {busy ? (
                          <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : (
                          <KeyRound className="size-3.5" />
                        )}
                        {t("Save key")}
                      </Button>
                      {provider.configured ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleDeleteKey(provider.id)}
                          className="h-8 rounded-lg text-zinc-500 hover:text-red-600"
                        >
                          <Trash2 className="size-3.5" />
                          {t("Remove")}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section
          data-testid="custom-providers-section"
          className="mt-10"
          aria-labelledby="custom-providers-heading"
        >
          <div className="flex items-center gap-2">
            <Cloud className="size-4 text-zinc-400" />
            <h2
              id="custom-providers-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.12em] text-zinc-500"
            >
              {t("Custom cloud providers")}
            </h2>
          </div>
          <p className="mt-2 max-w-2xl text-[12.5px] leading-6 text-zinc-500">
            {t("Add any OpenAI-compatible or Anthropic-compatible endpoint with its own Base URL, API key, optional headers and arbitrary model IDs. Fetched or manually added models become available to every model role.")}
          </p>

          <form
            data-testid="custom-provider-form"
            onSubmit={(event) => void handleCustomSubmit(event)}
            className="mt-3 rounded-2xl border border-[var(--fill-divider)] bg-[#fafafa] p-4"
          >
            <div className="flex items-center gap-2">
              <Plus className="size-3.5 text-zinc-400" />
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                {t(editingProviderId ? "Edit custom provider" : "Add custom provider")}
              </h3>
              {editingProviderId ? (
                <button
                  type="button"
                  onClick={resetCustomForm}
                  className="ml-auto text-[11.5px] text-zinc-500 hover:text-zinc-900"
                >
                  {t("Cancel")}
                </button>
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
              <label className="block">
                <span className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                  {t("Protocol")}
                </span>
                <Select
                  data-testid="custom-provider-protocol"
                  value={customProtocol}
                  disabled={customBusy !== null}
                  onChange={(event) =>
                    setCustomProtocol(
                      event.target.value as CustomProviderProtocol,
                    )
                  }
                  className="flex h-9 w-full rounded-xl border border-[var(--fill-divider)] bg-white px-3 text-sm text-zinc-900 outline-none focus:border-zinc-400 focus:ring-4 focus:ring-zinc-900/5"
                >
                  {CUSTOM_PROVIDER_PROTOCOLS.map((protocol) => (
                    <option key={protocol} value={protocol}>
                      {t(PROTOCOL_LABELS[protocol])}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                  {t("Base URL")}
                </span>
                <Input
                  data-testid="custom-provider-base-url"
                  value={customBaseUrl}
                  disabled={customBusy !== null}
                  onChange={(event) => setCustomBaseUrl(event.target.value)}
                  placeholder="https://api.example.com/v1"
                  className="h-9 rounded-xl font-mono text-[12.5px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                  {t("API key")}
                </span>
                <Input
                  data-testid="custom-provider-api-key"
                  type="password"
                  autoComplete="off"
                  value={customApiKey}
                  disabled={customBusy !== null}
                  onChange={(event) => setCustomApiKey(event.target.value)}
                  placeholder={
                    editingProviderId
                      ? t("Leave blank to keep the stored key")
                      : "sk-…"
                  }
                  className="h-9 rounded-xl font-mono text-[12.5px]"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11.5px] font-medium text-zinc-500">
                  {t("Extra headers (Name: Value per line or JSON, encrypted in Vault)")}
                </span>
                <Textarea
                  data-testid="custom-provider-headers"
                  rows={2}
                  value={customHeaders}
                  disabled={customBusy !== null}
                  onChange={(event) => setCustomHeaders(event.target.value)}
                  placeholder="X-Custom-Header: value"
                  className="w-full rounded-xl border border-[var(--fill-divider)] bg-white px-3 py-2 font-mono text-[12px] text-zinc-900 outline-none focus:border-zinc-400 focus:ring-4 focus:ring-zinc-900/5"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                data-testid="custom-provider-submit"
                disabled={customBusy !== null}
                className="h-9 rounded-xl px-3.5"
              >
                {customBusy === "save" ? (
                  <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <Plus className="size-3.5" />
                )}
                {t(editingProviderId ? "Save changes" : "Add provider")}
              </Button>
              <span className="text-[11px] text-zinc-400">
                {t("API keys and headers are encrypted in the Vault and never echoed back.")}
              </span>
            </div>
          </form>

          <div
            data-testid="custom-provider-list"
            className="mt-4 flex flex-col gap-3"
          >
            {customProviders.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[var(--fill-divider)] px-4 py-5 text-center text-[12px] text-zinc-400">
                {t("No custom providers yet. Add an OpenAI or Anthropic compatible endpoint above.")}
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
                    className="rounded-2xl border border-[var(--fill-divider)] bg-white p-4 shadow-[0_1px_2px_rgba(17,24,39,0.03)]"
                  >
                    <div className="flex flex-wrap items-start gap-2">
                      <span className="inline-flex size-9 items-center justify-center rounded-xl bg-[var(--fill-secondary)] text-zinc-600">
                        <Cloud className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                            {provider.label}
                          </h3>
                          <span className="rounded-full border border-[var(--fill-divider)] bg-[#f7f7f8] px-2 py-0.5 text-[10px] font-medium text-zinc-500">
                            {t(PROTOCOL_LABELS[
                              provider.protocol === "anthropic-compatible"
                                ? "anthropic-compatible"
                                : "openai-compatible"
                            ])}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                              provider.configured
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-amber-200 bg-amber-50 text-amber-700",
                            )}
                          >
                            <span
                              className={cn(
                                "size-1.5 rounded-full",
                                provider.configured
                                  ? "bg-emerald-500"
                                  : "bg-amber-500",
                              )}
                            />
                            {t(provider.configured ? "Configured" : "Not configured")}
                          </span>
                        </div>
                        <p className="mt-1 break-all font-mono text-[11.5px] text-zinc-500">
                          {provider.baseUrl}
                        </p>
                        <p
                          data-testid="custom-provider-mask"
                          className="mt-1 font-mono text-[11px] text-zinc-400"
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
                          className="h-8 rounded-lg border-[var(--fill-divider)] bg-white px-2.5 text-[11px]"
                        >
                          {customBusy === `test:${provider.id}` ? (
                            <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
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
                          className="h-8 rounded-lg border-[var(--fill-divider)] bg-white px-2.5 text-[11px]"
                        >
                          {customBusy === `fetch:${provider.id}` ? (
                            <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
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
                          className="h-8 rounded-lg px-2 text-[11px] text-red-500 hover:text-red-600"
                        >
                          <Trash2 className="size-3.5" />
                          {t("Delete")}
                        </Button>
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl border border-[var(--fill-divider)] bg-[#fafafa] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11.5px] font-medium text-zinc-600">
                          {t("Model IDs")}
                        </span>
                        <span className="text-[10.5px] text-zinc-400">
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
                            className="h-8 w-44 rounded-lg bg-white font-mono text-[11.5px]"
                          />
                          <Button
                            type="button"
                            size="sm"
                            data-testid="custom-provider-model-add"
                            disabled={
                              customBusy !== null ||
                              !(modelDrafts[provider.id] ?? "").trim()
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
                          <span className="text-[11px] text-zinc-400">
                            {t("No models yet. Fetch models or add a model ID manually.")}
                          </span>
                        ) : (
                          provider.models.map((model) => (
                            <span
                              key={model}
                              data-testid="custom-provider-model"
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--fill-divider)] bg-white px-2.5 py-1 font-mono text-[11px] text-zinc-700"
                            >
                              {model}
                              <button
                                type="button"
                                data-testid="custom-provider-model-remove"
                                aria-label={`${t("Remove")} ${model}`}
                                disabled={customBusy !== null}
                                onClick={() => void handleRemoveModel(provider, model)}
                                className="text-zinc-400 hover:text-red-600"
                              >
                                ×
                              </button>
                            </span>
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

        <section className="mt-10" aria-labelledby="model-routes-heading">
          <div className="flex items-center gap-2">
            <Route className="size-4 text-zinc-400" />
            <h2
              id="model-routes-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.12em] text-zinc-500"
            >
              {t("Model routing by role")}
            </h2>
          </div>
          <div className="mt-3 flex flex-col gap-3">
            {MODEL_ROLES.map((role) => {
              const draft = routeDrafts[role];
              const status = settings.routes[role];
              const Icon = ROLE_ICONS[role];
              const providerStatus = settings.providers.find(
                (provider) => provider.id === draft.provider,
              );
              const models = providerStatus?.models ?? [];
              const modelOptions = [...models];
              if (draft.model && !modelOptions.includes(draft.model)) {
                modelOptions.push(draft.model);
              }
              const busy = busyRoute === role;
              const customModel = customModelDrafts[role] ?? "";
              return (
                <div
                  key={role}
                  data-testid={`model-route-${role}`}
                  className="rounded-2xl border border-[var(--fill-divider)] bg-white p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-xl bg-[var(--fill-secondary)] text-zinc-600">
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
                        {t(MODEL_ROLE_LABELS[role])}
                      </h3>
                      <p className="text-[11.5px] text-zinc-400">
                        {t(
                          role === "reasoning"
                            ? "Drives Main Chat and primary agent reasoning"
                            : role === "vision"
                              ? "Understands Live Browser screenshots"
                              : "Distills new Memory entries in the background",
                        )}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                        status.configured
                          ? "border-emerald-200/70 bg-emerald-50 text-emerald-700"
                          : "border-amber-200/70 bg-amber-50 text-amber-700",
                      )}
                    >
                      {t(status.configured ? "Active" : "Needs provider key")}
                    </span>
                  </div>

                  <div className="mt-3 grid gap-2 lg:grid-cols-[1fr_1fr_150px_auto]">
                    <div>
                      <label
                        htmlFor={`route-provider-${role}`}
                        className="sr-only"
                      >
                        {t("{role} provider", { role: t(MODEL_ROLE_LABELS[role]) })}
                      </label>
                      <Select
                        id={`route-provider-${role}`}
                        aria-label={t("{role} provider", {
                          role: t(MODEL_ROLE_LABELS[role]),
                        })}
                        value={draft.provider}
                        disabled={busy}
                        onChange={(event) => {
                          const provider = event.target.value;
                          const nextProvider = settings.providers.find(
                            (item) => item.id === provider,
                          );
                          setRouteDrafts((current) =>
                            current
                              ? {
                                  ...current,
                                  [role]: {
                                    provider,
                                    model:
                                      nextProvider?.defaultModel ??
                                      nextProvider?.models[0] ??
                                      "",
                                  },
                                }
                              : current,
                          );
                        }}
                        className="flex h-10 w-full rounded-xl border border-[var(--fill-divider)] bg-white px-3 text-sm text-zinc-900 shadow-sm outline-none focus:border-zinc-400 focus:ring-4 focus:ring-zinc-900/5"
                      >
                        {settings.providers.map((provider) => (
                          <option key={provider.id} value={provider.id}>
                            {provider.label}
                            {provider.configured ? "" : ` (${t("no key")})`}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label
                        htmlFor={`route-model-${role}`}
                        className="sr-only"
                      >
                        {t("{role} model", { role: t(MODEL_ROLE_LABELS[role]) })}
                      </label>
                      <Select
                        id={`route-model-${role}`}
                        aria-label={t("{role} model", {
                          role: t(MODEL_ROLE_LABELS[role]),
                        })}
                        value={draft.model}
                        disabled={busy}
                        onChange={(event) => {
                          const model = event.target.value;
                          setRouteDrafts((current) =>
                            current
                              ? {
                                  ...current,
                                  [role]: { ...current[role], model },
                                }
                              : current,
                          );
                        }}
                        className="flex h-10 w-full rounded-xl border border-[var(--fill-divider)] bg-white px-3 font-mono text-[12.5px] text-zinc-900 shadow-sm outline-none focus:border-zinc-400 focus:ring-4 focus:ring-zinc-900/5"
                      >
                        {modelOptions.length === 0 ? (
                          <option value="">{t("No models")}</option>
                        ) : (
                          modelOptions.map((model) => (
                            <option key={model} value={model}>
                              {model}
                            </option>
                          ))
                        )}
                      </Select>
                    </div>
                    <div>
                      <label
                        htmlFor={`route-custom-model-${role}`}
                        className="sr-only"
                      >
                        {t("{role} custom model ID", {
                          role: t(MODEL_ROLE_LABELS[role]),
                        })}
                      </label>
                      <Input
                        id={`route-custom-model-${role}`}
                        data-testid={`route-custom-model-${role}`}
                        aria-label={t("{role} custom model ID", {
                          role: t(MODEL_ROLE_LABELS[role]),
                        })}
                        value={customModel}
                        disabled={busy}
                        onChange={(event) =>
                          setCustomModelDrafts((current) => ({
                            ...current,
                            [role]: event.target.value,
                          }))
                        }
                        placeholder={t("Custom model ID")}
                        className="h-10 rounded-xl font-mono text-[12px]"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleSaveRoute(role)}
                      className="h-10 rounded-xl px-3.5"
                    >
                      {busy ? (
                        <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      ) : (
                        <Check className="size-3.5" />
                      )}
                      {t("Save")}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {!modelsOnly ? (
          <>
            <PasskeySettingsPanel />
            <MemorySettingsPanel />
            <NotificationSettingsPanel />
            <SandboxResetPanel />
          </>
        ) : null}
      </div>
    </div>
  );
}
