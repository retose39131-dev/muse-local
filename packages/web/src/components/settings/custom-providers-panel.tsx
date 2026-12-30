import { useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import type { ProviderStatus } from "@muse/shared";
import type { ModelProvidersController } from "../../hooks/use-model-providers";
import { useI18n } from "../../lib/i18n";
import { SettingsSubpageHeader } from "../common/setting-row";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { CustomProviderForm } from "./custom-provider-form";
import { CustomProviderListCard } from "./custom-provider-list-card";

export type CustomProvidersViewMode = "drilldown" | "list" | "form" | "all";

export type CustomProvidersPanelProps = Pick<
  ModelProvidersController,
  | "editingProviderId" | "customName" | "setCustomName" | "customProtocol" | "setCustomProtocol"
  | "customBaseUrl" | "setCustomBaseUrl" | "customApiKey" | "setCustomApiKey"
  | "customHeaders" | "setCustomHeaders" | "editingHeaderNames"
  | "clearCustomHeaders" | "setClearCustomHeaders" | "customBusy"
  | "modelDrafts" | "setModelDrafts" | "resetCustomForm" | "beginEditCustom"
  | "handleCustomSubmit" | "handleCustomTest" | "handleCustomFetchModels"
  | "handleCustomDelete" | "handleAddModel" | "handleRemoveModel"
> & {
  customProviders: ProviderStatus[];
  view?: CustomProvidersViewMode;
  onOpenForm?: () => void;
  onCloseForm?: () => void;
};

/** Orchestrating view for custom cloud model providers settings. */
export function CustomProvidersPanel(props: CustomProvidersPanelProps) {
  const {
    customProviders, view = "drilldown", onOpenForm, onCloseForm,
    editingProviderId, customName, customBaseUrl, customBusy,
    modelDrafts, setModelDrafts, resetCustomForm, beginEditCustom,
    handleCustomSubmit, handleCustomTest, handleCustomFetchModels,
    handleCustomDelete, handleAddModel, handleRemoveModel,
  } = props;
  const { t } = useI18n();
  const [internalFormOpen, setInternalFormOpen] = useState(false);
  const [pendingClose, setPendingClose] = useState(false);
  const [closingExternal, setClosingExternal] = useState(false);

  const formActive = view === "form" || (view === "drilldown" && internalFormOpen);
  if (formActive && pendingClose && customBusy === null && !editingProviderId && !customName && !customBaseUrl) {
    setPendingClose(false);
    if (view === "drilldown") setInternalFormOpen(false);
    else setClosingExternal(true);
  }

  useEffect(() => {
    if (!closingExternal) return;
    setClosingExternal(false);
    onCloseForm?.();
  }, [closingExternal, onCloseForm]);

  const openForm = (provider?: ProviderStatus) => {
    setPendingClose(false);
    if (provider) beginEditCustom(provider);
    else resetCustomForm();
    if (view === "drilldown") setInternalFormOpen(true);
    onOpenForm?.();
  };
  const cancelAndClose = () => {
    setPendingClose(false);
    resetCustomForm();
    if (view === "drilldown") setInternalFormOpen(false);
    if (formActive) onCloseForm?.();
  };
  const submitAndTrack = async (event: FormEvent<HTMLFormElement>) => {
    setPendingClose(formActive && customName.trim().length > 0 && customBaseUrl.trim().length > 0);
    await handleCustomSubmit(event);
  };

  const formNode = (
    <CustomProviderForm {...props} resetCustomForm={cancelAndClose} handleCustomSubmit={submitAndTrack} />
  );

  if (formActive) {
    return (
      <section data-testid="custom-providers-section" className="flex flex-col gap-3">
        <SettingsSubpageHeader
          title={t(editingProviderId ? "Edit custom provider" : "Add custom provider")}
          backLabel={t("Back")}
          backTestId="custom-provider-subpage-back"
          onBack={cancelAndClose}
        />
        {formNode}
      </section>
    );
  }

  return (
    <section data-testid="custom-providers-section" aria-labelledby="custom-providers-heading" className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="custom-providers-heading" className="text-subheadline-emphasized text-text-secondary">
          {t(view === "all" ? "Custom cloud providers" : "Custom providers")}
        </h2>
        {view !== "all" ? (
          <Button type="button" variant="link" size="sm" data-testid="custom-provider-open-add" disabled={customBusy !== null} onClick={() => openForm()} className="h-auto py-0">
            <Plus data-icon="inline-start" aria-hidden="true" />
            {t("Add")}
          </Button>
        ) : null}
      </div>
      {view === "all" ? formNode : null}
      <div data-testid="custom-provider-list" className="flex flex-col gap-3">
        {customProviders.length === 0 ? (
          <EmptyState
            description={t("No custom providers yet. Click Add to connect an OpenAI or Anthropic compatible endpoint.")}
            className="rounded-16 bg-fill-secondary-elevated py-5"
          />
        ) : (
          customProviders.map((provider) => (
            <CustomProviderListCard
              key={provider.id} provider={provider} customBusy={customBusy}
              modelDraft={modelDrafts[provider.id] ?? ""}
              onModelDraftChange={(value) => setModelDrafts((current) => ({ ...current, [provider.id]: value }))}
              onTest={handleCustomTest} onFetchModels={handleCustomFetchModels}
              onEdit={(target) => openForm(target)} onDelete={handleCustomDelete}
              onAddModel={handleAddModel} onRemoveModel={handleRemoveModel}
            />
          ))
        )}
      </div>
    </section>
  );
}
