import { KeyRound, Trash2 } from "lucide-react";
import type { ProviderStatus } from "@muse/shared";
import type { ModelProvidersController } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import { SettingsGroup } from "../common/setting-row";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export type BuiltinProviderKeysPanelProps = Pick<
  ModelProvidersController,
  "keyDrafts" | "setKeyDrafts" | "busyProvider" | "handleSaveKey" | "handleDeleteKey"
> & {
  builtinProviders: ProviderStatus[];
};

export function BuiltinProviderKeysPanel({
  builtinProviders,
  keyDrafts,
  setKeyDrafts,
  busyProvider,
  handleSaveKey,
  handleDeleteKey,
}: BuiltinProviderKeysPanelProps) {
  const { t } = useI18n();

  return (
    <SettingsGroup label={t("Built-in providers")} divided>
      {builtinProviders.map((provider) => {
        const busy = busyProvider === provider.id;
        return (
          <div
            key={provider.id}
            data-testid={`provider-card-${provider.id}`}
            className="flex flex-col gap-2.5 px-3 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-body-medium-muse text-text-primary">
                  {provider.label}
                </h3>
                <p
                  data-testid={`provider-mask-${provider.id}`}
                  className="mt-0.5 font-mono text-caption-1 text-text-secondary"
                >
                  {provider.keyMasked ?? t("No key stored")}
                </p>
              </div>
              <Badge tone={provider.configured ? "success" : "neutral"}>
                {t(provider.configured ? "Configured" : "Not configured")}
              </Badge>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <FieldLabel
                htmlFor={`provider-key-${provider.id}`}
                className="sr-only"
              >
                {t("{provider} API key", { provider: provider.label })}
              </FieldLabel>
              <Input
                id={`provider-key-${provider.id}`}
                aria-label={t("{provider} API key", {
                  provider: provider.label,
                })}
                type="password"
                autoComplete="off"
                spellCheck={false}
                inputSize="sm"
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
                className="min-w-0 flex-1 bg-fill-primary font-mono"
              />
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  aria-busy={busy}
                  disabled={busy}
                  onClick={() => void handleSaveKey(provider.id)}
                >
                  {busy ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <KeyRound data-icon="inline-start" aria-hidden="true" />
                  )}
                  {t("Save key")}
                </Button>
                {provider.configured ? (
                  <Button
                    type="button"
                    variant="ghost-destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleDeleteKey(provider.id)}
                  >
                    <Trash2 data-icon="inline-start" aria-hidden="true" />
                    {t("Remove")}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </SettingsGroup>
  );
}
