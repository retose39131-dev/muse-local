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
        <section className="mt-10" aria-labelledby="model-routes-heading">
          <div className="flex items-center gap-2">
            <Route className="size-4 text-text-tertiary" />
            <h2
              id="model-routes-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary"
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
                  className="rounded-2xl border border-fill-divider bg-fill-primary p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-xl bg-fill-secondary text-text-secondary">
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[13.5px] font-semibold text-text-primary">
                        {t(MODEL_ROLE_LABELS[role])}
                      </h3>
                      <p className="text-[11.5px] text-text-tertiary">
                        {t(
                          role === "reasoning"
                            ? "Drives Main Chat and primary agent reasoning"
                            : role === "vision"
                              ? "Understands Live Browser screenshots"
                              : "Distills new Memory entries in the background",
                        )}
                      </p>
                    </div>
                    <Badge
                      tone={status.configured ? "success" : "warning"}
                      framed
                      className="ml-auto px-2 py-0.5 text-[10.5px]"
                    >
                      {t(status.configured ? "Active" : "Needs provider key")}
                    </Badge>
                  </div>

                  <div className="mt-3 grid gap-2 lg:grid-cols-[1fr_1fr_150px_auto]">
                    <div>
                      <FieldLabel
                        htmlFor={`route-provider-${role}`}
                        className="sr-only"
                      >
                        {t("{role} provider", { role: t(MODEL_ROLE_LABELS[role]) })}
                      </FieldLabel>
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
                                      nextProvider?.defaultModel ?? nextProvider?.models[0] ?? "",
                                  },
                                }
                              : current,
                          );
                        }}
                        className="flex h-10 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary shadow-sm outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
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
                      <FieldLabel
                        htmlFor={`route-model-${role}`}
                        className="sr-only"
                      >
                        {t("{role} model", { role: t(MODEL_ROLE_LABELS[role]) })}
                      </FieldLabel>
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
                        className="flex h-10 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 font-mono text-[12.5px] text-text-primary shadow-sm outline-none focus:border-accent focus:ring-4 focus:ring-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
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
                      <FieldLabel
                        htmlFor={`route-custom-model-${role}`}
                        className="sr-only"
                      >
                        {t("{role} custom model ID", {
                          role: t(MODEL_ROLE_LABELS[role]),
                        })}
                      </FieldLabel>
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
                      aria-busy={busy}
                      disabled={busy}
                      onClick={() => void handleSaveRoute(role)}
                      className="h-10 rounded-xl px-3.5"
                    >
                      {busy ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        <Check data-icon="inline-start" />
                      )}
                      {t("Save")}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
  );
}
