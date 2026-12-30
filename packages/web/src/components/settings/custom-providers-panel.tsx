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
      aria-labelledby="custom-providers-heading"
      className="flex flex-col gap-2.5"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="custom-providers-heading"
          className="text-subheadline-emphasized text-text-secondary"
        >
          {t("Custom cloud providers")}
        </h2>
        <p className="text-footnote text-text-secondary">
          {t(
            "Add any OpenAI-compatible or Anthropic-compatible endpoint with its own Base URL, API key, optional headers and arbitrary model IDs. Fetched or manually added models become available to every model role.",
          )}
        </p>
      </div>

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

      <div data-testid="custom-provider-list" className="flex flex-col gap-3">
        {customProviders.length === 0 ? (
          <EmptyState
            description={t("No custom providers yet. Add an OpenAI or Anthropic compatible endpoint above.")}
            className="rounded-16 bg-fill-secondary-elevated py-5"
          />
        ) : (
          customProviders.map((provider) => (
            <CustomProviderListCard
              key={provider.id}
              provider={provider}
              customBusy={customBusy}
              modelDraft={modelDrafts[provider.id] ?? ""}
              onModelDraftChange={(value) =>
                setModelDrafts((current) => ({ ...current, [provider.id]: value }))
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
