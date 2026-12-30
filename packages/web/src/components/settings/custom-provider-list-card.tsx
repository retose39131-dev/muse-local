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
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input } from "../ui/input";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";
import { customProviderProtocolLabel } from "./custom-provider-form";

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
  const testing = customBusy === `test:${provider.id}`;
  const fetching = customBusy === `fetch:${provider.id}`;
  const anyBusy = customBusy !== null;

  return (
    <Card asChild variant="grouped">
      <article
        data-testid="custom-provider-card"
        data-provider-id={provider.id}
        data-configured={provider.configured ? "true" : "false"}
        className="flex flex-col gap-3 p-3.5"
      >
        <div className="flex flex-col gap-2.5">
          <div className="flex items-start gap-2.5">
            <Cloud
              className="mt-0.5 size-4 shrink-0 text-text-secondary"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-body-medium-muse text-text-primary">
                  {provider.label}
                </h3>
                <Badge tone="neutral">
                  {customProviderProtocolLabel(provider.protocol, t)}
                </Badge>
                <Badge tone={provider.configured ? "success" : "warning"}>
                  {t(provider.configured ? "Configured" : "Not configured")}
                </Badge>
              </div>
              <p className="mt-1 break-all font-mono text-caption-1 text-text-secondary">
                {provider.baseUrl}
              </p>
              <p
                data-testid="custom-provider-mask"
                className="mt-0.5 font-mono text-caption-1 text-text-tertiary"
              >
                {provider.keyMasked ?? t("No key stored")}
                {provider.headerNames.length > 0
                  ? ` · ${t("Vault headers:")} ${provider.headerNames.join(", ")}`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="custom-provider-test"
              aria-busy={testing}
              disabled={anyBusy}
              onClick={() => void onTest(provider)}
            >
              {testing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
              )}
              {t("Test")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="custom-provider-fetch-models"
              aria-busy={fetching}
              disabled={anyBusy}
              onClick={() => void onFetchModels(provider)}
            >
              {fetching ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Route data-icon="inline-start" aria-hidden="true" />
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
            >
              <Pencil data-icon="inline-start" aria-hidden="true" />
              {t("Edit")}
            </Button>
            <Button
              type="button"
              variant="ghost-destructive"
              size="sm"
              data-testid="custom-provider-delete"
              disabled={anyBusy}
              onClick={() => void onDelete(provider)}
            >
              <Trash2 data-icon="inline-start" aria-hidden="true" />
              {t("Delete")}
            </Button>
          </div>
        </div>

        <Separator />

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-footnote-medium text-text-secondary">
              {t("Model IDs")}
            </span>
            <span className="text-caption-1 text-text-tertiary">
              {provider.models.length} {t("available")}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <Input
                data-testid="custom-provider-model-input"
                inputSize="sm"
                value={modelDraft}
                disabled={anyBusy}
                onChange={(event) => onModelDraftChange(event.target.value)}
                placeholder={t("Arbitrary model ID")}
                className="w-40 bg-fill-primary font-mono"
              />
              <Button
                type="button"
                size="sm"
                data-testid="custom-provider-model-add"
                disabled={anyBusy || !modelDraft.trim()}
                onClick={() => void onAddModel(provider)}
              >
                <Plus data-icon="inline-start" aria-hidden="true" />
                {t("Add")}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {provider.models.length === 0 ? (
              <span className="text-caption-1 text-text-tertiary">
                {t("No models yet. Fetch models or add a model ID manually.")}
              </span>
            ) : (
              provider.models.map((model) => (
                <Badge
                  key={model}
                  data-testid="custom-provider-model"
                  tone="outline"
                  size="md"
                  className="bg-fill-primary font-mono text-text-primary"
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
    </Card>
  );
}
