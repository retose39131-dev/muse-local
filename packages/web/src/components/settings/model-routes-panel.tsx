import { Brain, Check, Eye, Route } from "lucide-react";
import {
  MODEL_ROLES,
  MODEL_ROLE_LABELS,
  type ModelRole,
  type ModelSettingsResponse,
} from "@muse/shared";
import type {
  ModelProvidersController,
  RouteDraft,
} from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import { SettingsGroup } from "../common/setting-row";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";

const ROLE_ICONS: Record<ModelRole, typeof Brain> = {
  reasoning: Route,
  vision: Eye,
  memory: Brain,
};

export interface ModelRoutesPanelProps {
  settings: ModelSettingsResponse;
  routeDrafts: Record<ModelRole, RouteDraft>;
  customModelDrafts: ModelProvidersController["customModelDrafts"];
  setRouteDrafts: ModelProvidersController["setRouteDrafts"];
  setCustomModelDrafts: ModelProvidersController["setCustomModelDrafts"];
  busyRoute: ModelProvidersController["busyRoute"];
  handleSaveRoute: ModelProvidersController["handleSaveRoute"];
}

export function ModelRoutesPanel({
  settings,
  routeDrafts,
  customModelDrafts,
  setRouteDrafts,
  setCustomModelDrafts,
  busyRoute,
  handleSaveRoute,
}: ModelRoutesPanelProps) {
  const { t } = useI18n();

  return (
    <SettingsGroup label={t("Model routing")} divided>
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
        const roleLabel = t(MODEL_ROLE_LABELS[role]);

        return (
          <div
            key={role}
            data-testid={`model-route-${role}`}
            className="flex flex-col gap-2.5 px-3 py-3"
          >
            <div className="flex items-start gap-2.5">
              <Icon
                className="mt-0.5 size-4 shrink-0 text-text-secondary"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <h3 className="text-body-medium-muse text-text-primary">
                  {roleLabel}
                </h3>
                <p className="mt-0.5 text-footnote text-text-secondary">
                  {t(
                    role === "reasoning"
                      ? "Drives Main Chat and primary agent reasoning"
                      : role === "vision"
                        ? "Understands Live Browser screenshots"
                        : "Distills new Memory entries in the background",
                  )}
                </p>
              </div>
              <Badge tone={status.configured ? "success" : "warning"}>
                {t(status.configured ? "Active" : "Needs provider key")}
              </Badge>
            </div>

            <div className="flex flex-col gap-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <FieldLabel
                    htmlFor={`route-provider-${role}`}
                    className="sr-only"
                  >
                    {t("{role} provider", { role: roleLabel })}
                  </FieldLabel>
                  <Select
                    id={`route-provider-${role}`}
                    aria-label={t("{role} provider", { role: roleLabel })}
                    variant="subtle"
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
                    className="w-full bg-fill-primary"
                  >
                    {settings.providers.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.label}
                        {provider.configured ? "" : ` (${t("no key")})`}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="min-w-0">
                  <FieldLabel
                    htmlFor={`route-model-${role}`}
                    className="sr-only"
                  >
                    {t("{role} model", { role: roleLabel })}
                  </FieldLabel>
                  <Select
                    id={`route-model-${role}`}
                    aria-label={t("{role} model", { role: roleLabel })}
                    variant="subtle"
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
                    className="w-full bg-fill-primary font-mono"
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
              </div>

              <div className="flex items-center gap-2">
                <FieldLabel
                  htmlFor={`route-custom-model-${role}`}
                  className="sr-only"
                >
                  {t("{role} custom model ID", { role: roleLabel })}
                </FieldLabel>
                <Input
                  id={`route-custom-model-${role}`}
                  data-testid={`route-custom-model-${role}`}
                  aria-label={t("{role} custom model ID", { role: roleLabel })}
                  inputSize="sm"
                  value={customModel}
                  disabled={busy}
                  onChange={(event) =>
                    setCustomModelDrafts((current) => ({
                      ...current,
                      [role]: event.target.value,
                    }))
                  }
                  placeholder={t("Custom model ID")}
                  className="min-w-0 flex-1 bg-fill-primary font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  aria-busy={busy}
                  disabled={busy}
                  onClick={() => void handleSaveRoute(role)}
                >
                  {busy ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Check data-icon="inline-start" aria-hidden="true" />
                  )}
                  {t("Save")}
                </Button>
              </div>
            </div>
          </div>
        );
      })}
    </SettingsGroup>
  );
}
