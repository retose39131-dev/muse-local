import {
  MODEL_ROLES,
  MODEL_ROLE_LABELS,
  type ModelSettingsResponse,
  type ProviderStatus,
} from "@muse/shared";
import type { ModelProvidersController } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import {
  SettingRow,
  SettingsGroup,
  SettingsSubpageHeader,
} from "../common/setting-row";
import { Button } from "../ui/button";
import { BuiltinProviderKeysPanel } from "./builtin-provider-keys-panel";
import { CustomProvidersPanel } from "./custom-providers-panel";
import { ModelRoutesPanel } from "./model-routes-panel";

export type ModelsSubpage = "routes" | "builtin" | "custom-form";

export interface ModelsSettingsEmbeddedProps {
  subpage: ModelsSubpage | null;
  onSelectSubpage: (next: ModelsSubpage | null) => void;
  settings: ModelSettingsResponse;
  builtinProviders: ProviderStatus[];
  customProviders: ProviderStatus[];
  controller: ModelProvidersController;
}

/** Calm cloud-Muse drill-down layout for Models & providers inside SettingsModal. */
export function ModelsSettingsEmbedded({
  subpage,
  onSelectSubpage,
  settings,
  builtinProviders,
  customProviders,
  controller,
}: ModelsSettingsEmbeddedProps) {
  const { t } = useI18n();
  const routeDrafts = controller.routeDrafts;

  if (subpage === "routes" && routeDrafts) {
    return (
      <>
        <SettingsSubpageHeader
          title={t("Model routing")}
          backLabel={t("Back")}
          backTestId="models-subpage-back"
          onBack={() => onSelectSubpage(null)}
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
      </>
    );
  }

  if (subpage === "builtin") {
    return (
      <>
        <SettingsSubpageHeader
          title={t("Built-in providers")}
          backLabel={t("Back")}
          backTestId="models-subpage-back"
          onBack={() => onSelectSubpage(null)}
        />
        <BuiltinProviderKeysPanel
          builtinProviders={builtinProviders}
          keyDrafts={controller.keyDrafts}
          setKeyDrafts={controller.setKeyDrafts}
          busyProvider={controller.busyProvider}
          handleSaveKey={controller.handleSaveKey}
          handleDeleteKey={controller.handleDeleteKey}
        />
      </>
    );
  }

  if (subpage === "custom-form") {
    return (
      <CustomProvidersPanel
        {...controller}
        customProviders={customProviders}
        view="form"
        onCloseForm={() => onSelectSubpage(null)}
      />
    );
  }

  return (
    <>
      <SettingsGroup
        label={t("Model routing")}
        action={
          <Button
            type="button"
            variant="link"
            size="sm"
            data-testid="models-open-routes"
            onClick={() => onSelectSubpage("routes")}
            className="h-auto py-0"
          >
            {t("Manage")}
          </Button>
        }
        divided
      >
        {MODEL_ROLES.map((role) => {
          const status = settings.routes[role];
          return (
            <SettingRow
              key={role}
              testId={`models-route-summary-${role}`}
              label={t(MODEL_ROLE_LABELS[role])}
              control={
                <span className="max-w-48 truncate font-mono text-footnote text-text-secondary">
                  {status.configured && status.model
                    ? status.model
                    : t("Not configured")}
                </span>
              }
              disclosure="chevron"
              onClick={() => onSelectSubpage("routes")}
            />
          );
        })}
      </SettingsGroup>

      <SettingsGroup
        label={t("Built-in providers")}
        action={
          <Button
            type="button"
            variant="link"
            size="sm"
            data-testid="models-open-builtin"
            onClick={() => onSelectSubpage("builtin")}
            className="h-auto py-0"
          >
            {t("Manage")}
          </Button>
        }
        divided
      >
        {builtinProviders.map((provider) => (
          <SettingRow
            key={provider.id}
            testId={`models-builtin-summary-${provider.id}`}
            label={provider.label}
            control={
              <span className="max-w-48 truncate font-mono text-footnote text-text-secondary">
                {provider.configured && provider.keyMasked
                  ? provider.keyMasked
                  : t("Not configured")}
              </span>
            }
            disclosure="chevron"
            onClick={() => onSelectSubpage("builtin")}
          />
        ))}
      </SettingsGroup>

      <CustomProvidersPanel
        {...controller}
        customProviders={customProviders}
        view="list"
        onOpenForm={() => onSelectSubpage("custom-form")}
      />
    </>
  );
}
