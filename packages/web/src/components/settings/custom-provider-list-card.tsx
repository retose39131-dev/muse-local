import {
  CheckCircle2,
  Cloud,
  Pencil,
  Plus,
  Route,
  Trash2,
} from "lucide-react";
import type { ProviderStatus } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { CUSTOM_PROVIDER_PROTOCOL_LABELS } from "./custom-provider-form";

export interface CustomProviderListCardProps {
  provider: ProviderStatus;
  customBusy: string | null;
  modelDraft: string;
  onModelDraftChange: (value: string) => void;
  onTest: (provider: ProviderStatus) => void | Promise<void>;
  onFetchModels: (provider: ProviderStatus) => void | Promise<void>;
  onEdit: (provider: ProviderStatus) => void;
  onDelete: (provider: ProviderStatus) => void | Promise<void>;
  onAddModel: (provider: ProviderStatus) => void | Promise<void>;
  onRemoveModel: (
    provider: ProviderStatus,
    model: string,
  ) => void | Promise<void>;
}

/** Presentational card for one configured custom cloud model provider. */
export function CustomProviderListCard({
  provider,
  customBusy,
  modelDraft,
  onModelDraftChange,
  onTest,
  onFetchModels,
  onEdit,
  onDelete,
  onAddModel,
  onRemoveModel,
}: CustomProviderListCardProps) {
  const { t } = useI18n();
  const busy = customBusy?.endsWith(`:${provider.id}`) ?? false;
  const testing = customBusy === `test:${provider.id}`;
  const fetching = customBusy === `fetch:${provider.id}`;
  const anyBusy = customBusy !== null;

  return (
    <article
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
                CUSTOM_PROVIDER_PROTOCOL_LABELS[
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
            aria-busy={testing}
            disabled={busy || anyBusy}
            onClick={() => void onTest(provider)}
            className="h-8 rounded-lg border-fill-divider bg-fill-primary px-2.5 text-[11px]"
          >
            {testing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <CheckCircle2 data-icon="inline-start" />
            )}
            {t("Test")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="custom-provider-fetch-models"
            aria-busy={fetching}
            disabled={busy || anyBusy}
            onClick={() => void onFetchModels(provider)}
            className="h-8 rounded-lg border-fill-divider bg-fill-primary px-2.5 text-[11px]"
          >
            {fetching ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Route data-icon="inline-start" />
            )}
            {t("Fetch models")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="custom-provider-edit"
            disabled={anyBusy}
            onClick={() => onEdit(provider)}
            className="h-8 rounded-lg px-2 text-[11px]"
          >
            <Pencil data-icon="inline-start" />
            {t("Edit")}
          </Button>
          <Button
            type="button"
            variant="ghost-destructive"
            size="sm"
            data-testid="custom-provider-delete"
            disabled={busy || anyBusy}
            onClick={() => void onDelete(provider)}
            className="h-8 rounded-lg px-2 text-[11px]"
          >
            <Trash2 data-icon="inline-start" />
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
              value={modelDraft}
              disabled={anyBusy}
              onChange={(event) => onModelDraftChange(event.target.value)}
              placeholder={t("Arbitrary model ID")}
              className="h-8 w-44 rounded-lg bg-fill-primary font-mono text-[11.5px]"
            />
            <Button
              type="button"
              size="sm"
              data-testid="custom-provider-model-add"
              disabled={anyBusy || !modelDraft.trim()}
              onClick={() => void onAddModel(provider)}
              className="h-8 rounded-lg px-2.5 text-[11px]"
            >
              <Plus data-icon="inline-start" />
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
                  disabled={anyBusy}
                  onClick={() => void onRemoveModel(provider, model)}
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
}
