import { AlertBanner } from "../ui/alert-banner";
import { ShieldCheck } from "lucide-react";
import { useModelProviders } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import type { Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { MemorySettingsPanel } from "./memory-settings-panel";
import { NotificationSettingsPanel } from "./notification-settings-panel";
import { PasskeySettingsPanel } from "./passkey-settings-panel";
import { SandboxResetPanel } from "./sandbox-reset-panel";
import { Badge } from "../ui/badge";
import { BuiltinProviderKeysPanel } from "../settings/builtin-provider-keys-panel";
import { CustomProvidersPanel } from "../settings/custom-providers-panel";
import { ModelRoutesPanel } from "../settings/model-routes-panel";
import { ModelSettingsAppearancePanel } from "../settings/model-settings-appearance-panel";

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
  const { t } = useI18n();
  const controller = useModelProviders();
  const {
    settings,
    routeDrafts,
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
  } = controller;

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-sm text-text-secondary sm:px-8">
        <span className="size-4 animate-spin rounded-full border-2 border-fill-divider border-t-text-primary" />
        {t("Loading model settings…")}
      </div>
    );
  }

  if (!settings || !routeDrafts) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-16 sm:px-8">
        <div
          role="alert"
          className="rounded-2xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-4 py-3 text-sm text-text-destructive"
        >
          {notice?.text ?? t("Unable to load model settings.")}
        </div>
      </div>
    );
  }

  const builtinProviders = settings.providers.filter((provider) => provider.kind === "builtin");
  const customProviders = settings.providers.filter((provider) => provider.kind === "custom");
  const configuredCount = settings.providers.filter((provider) => provider.configured).length;

  return (
    <div className={cn("relative", !embedded && "min-h-full bg-bg-primary")}>
      <div
        className={cn(
          "relative mx-auto w-full",
          embedded ? "max-w-none" : "animate-fade-up max-w-4xl px-5 pb-20 pt-20 sm:px-8 sm:pt-24",
        )}
      >
        {!modelsOnly ? (
          <>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-text-tertiary">
              {t("Workspace Settings")}
            </p>
            <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-text-primary sm:text-[36px]">
              {t("Settings")}
            </h1>
            <p className="mt-3 max-w-2xl text-[14px] leading-7 text-text-secondary">
              {t(
                "Configure appearance, language, cloud model providers, routing, security and notifications. Provider keys are encrypted in the Vault and stay outside the Sandbox.",
              )}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Badge tone="success" framed className="gap-1.5 px-2.5 py-1 text-[11px]">
                <ShieldCheck className="size-3.5" />
                {t("{configured} of {total} providers configured", {
                  configured: configuredCount,
                  total: settings.providers.length,
                })}
              </Badge>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-fill-divider bg-fill-secondary px-2.5 py-1 text-[11px] font-medium text-text-secondary">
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
          <ModelSettingsAppearancePanel
            theme={theme}
            onSetTheme={onSetTheme}
            onSelectLocale={handleLocale}
          />
        ) : null}

        <BuiltinProviderKeysPanel
          builtinProviders={builtinProviders}
          keyDrafts={keyDrafts}
          setKeyDrafts={setKeyDrafts}
          busyProvider={busyProvider}
          handleSaveKey={handleSaveKey}
          handleDeleteKey={handleDeleteKey}
        />

        <CustomProvidersPanel
          customProviders={customProviders}
          editingProviderId={editingProviderId}
          customName={customName}
          setCustomName={setCustomName}
          customProtocol={customProtocol}
          setCustomProtocol={setCustomProtocol}
          customBaseUrl={customBaseUrl}
          setCustomBaseUrl={setCustomBaseUrl}
          customApiKey={customApiKey}
          setCustomApiKey={setCustomApiKey}
          customHeaders={customHeaders}
          setCustomHeaders={setCustomHeaders}
          customBusy={customBusy}
          modelDrafts={modelDrafts}
          setModelDrafts={setModelDrafts}
          resetCustomForm={resetCustomForm}
          beginEditCustom={beginEditCustom}
          handleCustomSubmit={handleCustomSubmit}
          handleCustomTest={handleCustomTest}
          handleCustomFetchModels={handleCustomFetchModels}
          handleCustomDelete={handleCustomDelete}
          handleAddModel={handleAddModel}
          handleRemoveModel={handleRemoveModel}
        />

        <ModelRoutesPanel
          settings={settings}
          routeDrafts={routeDrafts}
          customModelDrafts={customModelDrafts}
          setRouteDrafts={controller.setRouteDrafts}
          setCustomModelDrafts={setCustomModelDrafts}
          busyRoute={busyRoute}
          handleSaveRoute={handleSaveRoute}
        />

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
