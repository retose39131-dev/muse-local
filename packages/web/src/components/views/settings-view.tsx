import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useModelProviders } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import type { Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { BuiltinProviderKeysPanel } from "../settings/builtin-provider-keys-panel";
import { CustomProvidersPanel } from "../settings/custom-providers-panel";
import { ModelRoutesPanel } from "../settings/model-routes-panel";
import { ModelSettingsAppearancePanel } from "../settings/model-settings-appearance-panel";
import {
  ModelsSettingsEmbedded,
  type ModelsSubpage,
} from "../settings/models-settings-subviews";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Spinner } from "../ui/spinner";
import { MemorySettingsPanel } from "./memory-settings-panel";
import { NotificationSettingsPanel } from "./notification-settings-panel";
import { PasskeySettingsPanel } from "./passkey-settings-panel";
import { SandboxResetPanel } from "./sandbox-reset-panel";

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
  const [subpage, setSubpage] = useState<ModelsSubpage | null>(null);
  const controller = useModelProviders();
  const { settings, routeDrafts, loading, notice } = controller;

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-subheadline text-text-secondary sm:px-8">
        <Spinner />
        {t("Loading model settings…")}
      </div>
    );
  }

  if (!settings || !routeDrafts) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-16 sm:px-8">
        <AlertBanner tone="error">
          {notice?.text ?? t("Unable to load model settings.")}
        </AlertBanner>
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
          "relative mx-auto flex w-full flex-col gap-5",
          embedded
            ? "max-w-none"
            : "animate-fade-up max-w-4xl px-5 pb-20 pt-20 sm:px-8 sm:pt-24",
        )}
      >
        {!modelsOnly ? (
          <header className="flex flex-col gap-2">
            <p className="text-footnote-medium text-text-secondary">
              {t("Workspace Settings")}
            </p>
            <h1 className="text-title-1-emphasized text-text-primary">
              {t("Settings")}
            </h1>
            <p className="max-w-2xl text-subheadline text-text-secondary">
              {t(
                "Configure appearance, language, cloud model providers, routing, security and notifications. Provider keys are encrypted in the Vault and stay outside the Sandbox.",
              )}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Badge tone="success" size="md">
                <ShieldCheck aria-hidden="true" />
                {t("{configured} of {total} providers configured", {
                  configured: configuredCount,
                  total: settings.providers.length,
                })}
              </Badge>
              <Badge tone="neutral" size="md">
                {t("Vault encrypted · never inside Sandbox")}
              </Badge>
            </div>
          </header>
        ) : null}

        {notice ? (
          <AlertBanner tone={notice.kind} testId="settings-notice">
            {notice.text}
          </AlertBanner>
        ) : null}

        {embedded && modelsOnly ? (
          <ModelsSettingsEmbedded
            subpage={subpage}
            onSelectSubpage={setSubpage}
            settings={settings}
            builtinProviders={builtinProviders}
            customProviders={customProviders}
            controller={controller}
          />
        ) : (
          <>
            {!modelsOnly ? (
              <ModelSettingsAppearancePanel
                theme={theme}
                onSetTheme={onSetTheme}
                onSelectLocale={controller.handleLocale}
              />
            ) : null}
            <BuiltinProviderKeysPanel
              builtinProviders={builtinProviders}
              keyDrafts={controller.keyDrafts}
              setKeyDrafts={controller.setKeyDrafts}
              busyProvider={controller.busyProvider}
              handleSaveKey={controller.handleSaveKey}
              handleDeleteKey={controller.handleDeleteKey}
            />
            <CustomProvidersPanel
              view="all"
              customProviders={customProviders}
              {...controller}
            />
            <ModelRoutesPanel
              settings={settings}
              routeDrafts={routeDrafts}
              customModelDrafts={controller.customModelDrafts}
              setRouteDrafts={controller.setRouteDrafts}
              setCustomModelDrafts={controller.setCustomModelDrafts}
              busyRoute={controller.busyRoute}
              handleSaveRoute={controller.handleSaveRoute}
            />
            {!modelsOnly ? (
              <>
                <PasskeySettingsPanel />
                <MemorySettingsPanel />
                <NotificationSettingsPanel />
                <SandboxResetPanel />
              </>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
