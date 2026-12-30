import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CustomProviderProtocol, ProviderStatus } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  EMPTY_CUSTOM_PROVIDER_FORM,
  applyCustomHeadersInput,
  buildCustomProviderCreateRequest,
  buildCustomProviderUpdateRequest,
  customProviderToFormState,
  formatProviderTestNotice,
  validateCustomProviderDraft,
  type CustomProviderFormState,
  type ModelSettingsNotice,
} from "../lib/model-providers-draft";

export type { ModelSettingsNotice };

export function useCustomModelProviders({
  load,
  setNotice,
}: {
  load: () => Promise<boolean>;
  setNotice: (notice: ModelSettingsNotice) => void;
}) {
  const { t } = useI18n();
  const mountedRef = useRef(true);
  const busyRef = useRef<string | null>(null);
  const testingRef = useRef<string | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const [form, setForm] = useState<CustomProviderFormState>(EMPTY_CUSTOM_PROVIDER_FORM);
  const [customBusy, setCustomBusy] = useState<string | null>(null);
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});

  const setCustomName = useCallback((name: string) => setForm((c) => ({ ...c, name })), []);
  const setCustomProtocol = useCallback((protocol: CustomProviderProtocol) => setForm((c) => ({ ...c, protocol })), []);
  const setCustomBaseUrl = useCallback((baseUrl: string) => setForm((c) => ({ ...c, baseUrl })), []);
  const setCustomApiKey = useCallback((apiKey: string) => setForm((c) => ({ ...c, apiKey })), []);
  const setCustomHeaders = useCallback((headersInput: string) => setForm((c) => applyCustomHeadersInput(c, headersInput)), []);
  const setClearCustomHeaders = useCallback((clearHeaders: boolean) => setForm((c) => ({ ...c, clearHeaders })), []);

  const resetCustomForm = useCallback(() => setForm(EMPTY_CUSTOM_PROVIDER_FORM), []);
  const beginEditCustom = useCallback(
    (provider: ProviderStatus) => {
      setForm(customProviderToFormState(provider));
      setNotice(null);
    },
    [setNotice],
  );

  const runBusyAction = useCallback(
    async (busyKey: string, action: () => Promise<void>): Promise<boolean> => {
      if (busyRef.current) return false;
      busyRef.current = busyKey;
      setCustomBusy(busyKey);
      setNotice(null);
      try {
        await action();
        return true;
      } catch (error) {
        if (mountedRef.current) setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        return false;
      } finally {
        busyRef.current = null;
        if (mountedRef.current) setCustomBusy(null);
      }
    },
    [setNotice],
  );

  const handleCustomSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>): Promise<boolean> => {
      event.preventDefault();
      if (busyRef.current) return false;
      const validation = validateCustomProviderDraft(form, t);
      if (!validation.ok) {
        setNotice({ kind: "error", text: validation.errorText });
        return false;
      }
      return runBusyAction("save", async () => {
        const result = form.editingProviderId
          ? await api.updateCustomProvider(
              form.editingProviderId,
              buildCustomProviderUpdateRequest(validation, form.protocol),
            )
          : await api.createCustomProvider(
              buildCustomProviderCreateRequest(validation, form.protocol),
            );
        if (!mountedRef.current) return;
        const loaded = await load();
        if (!mountedRef.current) return;
        resetCustomForm();
        if (loaded) {
          setNotice({
            kind: "ok",
            text: t(
              form.editingProviderId
                ? 'Custom provider "{name}" updated.'
                : 'Custom provider "{name}" added.',
              { name: result.provider.label },
            ),
          });
        }
      });
    },
    [form, load, resetCustomForm, runBusyAction, setNotice, t],
  );

  const handleCustomTest = useCallback(
    async (provider: ProviderStatus) => {
      if (busyRef.current || testingRef.current) return;
      testingRef.current = provider.id;
      try {
        await runBusyAction(`test:${provider.id}`, async () => {
          const result = await api.testProvider(provider.id);
          if (!mountedRef.current) return;
          setNotice(formatProviderTestNotice(provider.label, result, t));
        });
      } finally {
        testingRef.current = null;
      }
    },
    [runBusyAction, setNotice, t],
  );

  const handleCustomFetchModels = useCallback(
    async (provider: ProviderStatus) => {
      await runBusyAction(`fetch:${provider.id}`, async () => {
        const result = await api.fetchProviderModels(provider.id);
        for (const model of result.models) {
          if (!mountedRef.current) return;
          await api.addProviderModel(provider.id, model);
        }
        if (!mountedRef.current) return;
        if (await load() && mountedRef.current) {
          setNotice({
            kind: "ok",
            text: t("Fetched {count} models for {provider}.", {
              count: result.models.length,
              provider: provider.label,
            }),
          });
        }
      });
    },
    [load, runBusyAction, setNotice, t],
  );

  const handleCustomDelete = useCallback(
    async (provider: ProviderStatus) => {
      await runBusyAction(`delete:${provider.id}`, async () => {
        await api.deleteProvider(provider.id);
        if (!mountedRef.current) return;
        setForm((current) =>
          current.editingProviderId === provider.id
            ? EMPTY_CUSTOM_PROVIDER_FORM
            : current,
        );
        if (await load() && mountedRef.current) {
          setNotice({
            kind: "ok",
            text: t('Custom provider "{name}" deleted.', { name: provider.label }),
          });
        }
      });
    },
    [load, runBusyAction, setNotice, t],
  );

  const handleAddModel = useCallback(
    async (provider: ProviderStatus) => {
      if (busyRef.current) return;
      const model = (modelDrafts[provider.id] ?? "").trim();
      if (!model) return;
      await runBusyAction(`model:${provider.id}`, async () => {
        await api.addProviderModel(provider.id, model);
        if (!mountedRef.current) return;
        setModelDrafts((current) => ({ ...current, [provider.id]: "" }));
        if (await load() && mountedRef.current) {
          setNotice({
            kind: "ok",
            text: t('Model "{model}" added to {provider}.', {
              model,
              provider: provider.label,
            }),
          });
        }
      });
    },
    [load, modelDrafts, runBusyAction, setNotice, t],
  );

  const handleRemoveModel = useCallback(
    async (provider: ProviderStatus, model: string) => {
      await runBusyAction(`model:${provider.id}`, async () => {
        await api.removeProviderModel(provider.id, model);
        if (!mountedRef.current) return;
        if (await load() && mountedRef.current) {
          setNotice({
            kind: "ok",
            text: t('Model "{model}" removed from {provider}.', {
              model,
              provider: provider.label,
            }),
          });
        }
      });
    },
    [load, runBusyAction, setNotice, t],
  );

  return {
    editingProviderId: form.editingProviderId,
    customName: form.name,
    setCustomName,
    customProtocol: form.protocol,
    setCustomProtocol,
    customBaseUrl: form.baseUrl,
    setCustomBaseUrl,
    customApiKey: form.apiKey,
    setCustomApiKey,
    customHeaders: form.headersInput,
    setCustomHeaders,
    editingHeaderNames: form.editingHeaderNames,
    clearCustomHeaders: form.clearHeaders,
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
  };
}
