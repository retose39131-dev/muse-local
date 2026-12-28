import { Cloud } from "lucide-react";
import type { ProviderStatus } from "@muse/shared";
import type { ModelProvidersController } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import { EmptyState } from "../ui/empty-state";
import { CustomProviderForm } from "./custom-provider-form";
import { CustomProviderListCard } from "./custom-provider-list-card";

export type CustomProvidersPanelProps = Pick<
  ModelProvidersController,
  | "editingProviderId"
  | "customName"
  | "setCustomName"
  | "customProtocol"
  | "setCustomProtocol"
  | "customBaseUrl"
  | "setCustomBaseUrl"
  | "customApiKey"
  | "setCustomApiKey"
  | "customHeaders"
  | "setCustomHeaders"
  | "editingHeaderNames"
  | "clearCustomHeaders"
  | "setClearCustomHeaders"
  | "customBusy"
  | "modelDrafts"
  | "setModelDrafts"
  | "resetCustomForm"
  | "beginEditCustom"
  | "handleCustomSubmit"
  | "handleCustomTest"
  | "handleCustomFetchModels"
  | "handleCustomDelete"
  | "handleAddModel"
  | "handleRemoveModel"
> & {
  customProviders: ProviderStatus[];
};

/** Orchestrating view for custom cloud model providers settings. */
export function CustomProvidersPanel({
  customProviders,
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
  editingHeaderNames,
  clearCustomHeaders,
  setClearCustomHeaders,
  customBusy,
  modelDrafts,
  setModelDrafts,
  resetCustomForm,
  beginEditCustom,
  handleCustomSubmit,
  handleCustomTest,
  handleCustomFetchModels,
  handleCustomDelete,
  handleAddModel,
  handleRemoveModel,
}: CustomProvidersPanelProps) {
  const { t } = useI18n();
  return (
    <section
      data-testid="custom-providers-section"
      className="mt-10"
      aria-labelledby="custom-providers-heading"
    >
      <div className="flex items-center gap-2">
        <Cloud className="size-4 text-text-tertiary" />
        <h2
          id="custom-providers-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.12em] text-text-secondary"
        >
          {t("Custom cloud providers")}
        </h2>
      </div>
      <p className="mt-2 max-w-2xl text-[12.5px] leading-6 text-text-secondary">
        {t(
          "Add any OpenAI-compatible or Anthropic-compatible endpoint with its own Base URL, API key, optional headers and arbitrary model IDs. Fetched or manually added models become available to every model role.",
        )}
      </p>

      <CustomProviderForm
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
        editingHeaderNames={editingHeaderNames}
        clearCustomHeaders={clearCustomHeaders}
        setClearCustomHeaders={setClearCustomHeaders}
        customBusy={customBusy}
        resetCustomForm={resetCustomForm}
        handleCustomSubmit={handleCustomSubmit}
      />

      <div data-testid="custom-provider-list" className="mt-4 flex flex-col gap-3">
        {customProviders.length === 0 ? (
          <EmptyState
            description={t("No custom providers yet. Add an OpenAI or Anthropic compatible endpoint above.")}
            className="rounded-2xl border border-dashed border-fill-divider py-5"
          />
        ) : (
          customProviders.map((provider) => (
            <CustomProviderListCard
              key={provider.id}
              provider={provider}
              customBusy={customBusy}
              modelDraft={modelDrafts[provider.id] ?? ""}
              onModelDraftChange={(value) =>
                setModelDrafts((current) => ({
                  ...current,
                  [provider.id]: value,
                }))
              }
              onTest={handleCustomTest}
              onFetchModels={handleCustomFetchModels}
              onEdit={beginEditCustom}
              onDelete={handleCustomDelete}
              onAddModel={handleAddModel}
              onRemoveModel={handleRemoveModel}
            />
          ))
        )}
      </div>
    </section>
  );
}
