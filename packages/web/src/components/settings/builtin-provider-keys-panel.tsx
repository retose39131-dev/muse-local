import { KeyRound, Trash2 } from "lucide-react";
import type { ProviderStatus } from "@muse/shared";
import type { ModelProvidersController } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { cn } from "../../lib/utils";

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
        <section className="mt-9" aria-labelledby="provider-keys-heading">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-text-tertiary" />
            <h2
              id="provider-keys-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary"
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
                  className="rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="text-[14px] font-semibold text-text-primary">
                      {provider.label}
                    </h3>
                    <Badge
                      tone={provider.configured ? "success" : "neutral"}
                      framed
                      className="ml-auto gap-1.5 px-2 py-0.5 text-[10.5px]"
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          provider.configured ? "bg-text-success" : "bg-fill-divider",
                        )}
                      />
                      {t(provider.configured ? "Configured" : "Not configured")}
                    </Badge>
                  </div>
                  <p
                    data-testid={`provider-mask-${provider.id}`}
                    className="mt-2 font-mono text-[12px] text-text-secondary"
                  >
                    {provider.keyMasked ?? t("No key stored")}
                  </p>
                  <div className="mt-3 flex flex-col gap-2">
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
                        aria-busy={busy}
                        disabled={busy}
                        onClick={() => void handleSaveKey(provider.id)}
                        className="h-8 rounded-lg"
                      >
                        {busy ? (
                          <Spinner data-icon="inline-start" />
                        ) : (
                          <KeyRound data-icon="inline-start" />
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
                          className="h-8 rounded-lg text-text-secondary hover:text-text-destructive"
                        >
                          <Trash2 data-icon="inline-start" />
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
  );
}
