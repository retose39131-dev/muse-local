import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
} from "react";
import type { WebhookDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  buildWebhookCreateRequest,
  buildWebhookUpdateRequest,
  validateWebhookDraft,
} from "../lib/webhook-draft";
import { useWebhookFormState } from "./use-webhook-form-state";

export interface NotificationNotice {
  kind: "ok" | "error";
  text: string;
}

export interface UseNotificationWebhooksOptions {
  busyRef?: MutableRefObject<string | null>;
  setBusy: (busy: string | null) => void;
  setNotice: (notice: NotificationNotice | null) => void;
  onLogsChanged: () => Promise<void> | void;
}

export function useNotificationWebhooks({
  busyRef: sharedBusyRef,
  setBusy,
  setNotice,
  onLogsChanged,
}: UseNotificationWebhooksOptions) {
  const { t } = useI18n();
  const [webhooks, setWebhooks] = useState<WebhookDto[]>([]);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const localBusyRef = useRef<string | null>(null);
  const busyRef = sharedBusyRef ?? localBusyRef;

  const resetNotice = useCallback(() => setNotice(null), [setNotice]);
  const form = useWebhookFormState({ onResetNotice: resetNotice });
  const {
    editingId,
    editingHeaderNames,
    name,
    setName,
    url,
    setUrl,
    template,
    setTemplate,
    headersText,
    setHeadersText,
    clearHeaders,
    setClearHeaders,
    draft,
    resetForm,
    finishEdit,
    clearEditingIfMatches,
    beginEditWebhook,
    cancelEditWebhook,
    webhookForm,
  } = form;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const reloadWebhooks = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    const next = await api.webhooks();
    if (!mountedRef.current || requestId !== loadSeqRef.current) return;
    setWebhooks(next.webhooks);
  }, []);

  const runMutation = useCallback(
    async (busyKey: string, task: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = busyKey;
      setBusy(busyKey);
      setNotice(null);
      try {
        await task();
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = null;
        if (mountedRef.current) setBusy(null);
      }
    },
    [setBusy, setNotice],
  );

  const handleSubmitWebhook = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busyRef.current) return;
      const validation = validateWebhookDraft(draft, t);
      if (!validation.ok) {
        setNotice({ kind: "error", text: validation.errorText });
        return;
      }
      if (editingId) {
        await runMutation("update-webhook", async () => {
          const result = await api.updateWebhook(
            editingId,
            buildWebhookUpdateRequest(validation),
          );
          if (!mountedRef.current) return;
          finishEdit();
          await reloadWebhooks();
          if (!mountedRef.current) return;
          setNotice({
            kind: "ok",
            text: t("Webhook {name} updated.", { name: result.webhook.name }),
          });
        });
        return;
      }
      await runMutation("create-webhook", async () => {
        await api.createWebhook(buildWebhookCreateRequest(validation));
        if (!mountedRef.current) return;
        resetForm();
        await reloadWebhooks();
        if (!mountedRef.current) return;
        setNotice({
          kind: "ok",
          text: t("Webhook created. Auth headers are encrypted in the Vault."),
        });
      });
    },
    [draft, editingId, finishEdit, reloadWebhooks, resetForm, runMutation, setNotice, t],
  );

  const handleToggleWebhook = useCallback(
    (webhook: WebhookDto) =>
      runMutation(`toggle-${webhook.id}`, async () => {
        await api.updateWebhook(webhook.id, { enabled: !webhook.enabled });
        if (!mountedRef.current) return;
        await reloadWebhooks();
      }),
    [reloadWebhooks, runMutation],
  );

  const handleTestWebhook = useCallback(
    (webhook: WebhookDto) =>
      runMutation(`test-${webhook.id}`, async () => {
        const result = await api.testWebhook(webhook.id);
        if (!mountedRef.current) return;
        await onLogsChanged();
        if (!mountedRef.current) return;
        if (!result.ok) {
          setNotice({
            kind: "error",
            text: t("Test webhook failed: {error}", {
              error: result.error
                ? translateError(result.error)
                : t("unknown error"),
            }),
          });
          return;
        }
        setNotice({
          kind: "ok",
          text: t("Test notification delivered to {name} (HTTP {status}).", {
            name: webhook.name,
            status: result.statusCode ?? 200,
          }),
        });
      }),
    [onLogsChanged, runMutation, setNotice, t],
  );

  const handleDeleteWebhook = useCallback(
    (webhook: WebhookDto) =>
      runMutation(`delete-${webhook.id}`, async () => {
        await api.deleteWebhook(webhook.id);
        if (!mountedRef.current) return;
        clearEditingIfMatches(webhook.id);
        await reloadWebhooks();
        if (!mountedRef.current) return;
        setNotice({
          kind: "ok",
          text: t("Webhook {name} removed.", { name: webhook.name }),
        });
      }),
    [clearEditingIfMatches, reloadWebhooks, runMutation, setNotice, t],
  );

  const webhookActions = useMemo(
    () => ({
      onSubmit: handleSubmitWebhook,
      onEdit: beginEditWebhook,
      onCancelEdit: cancelEditWebhook,
      onToggle: handleToggleWebhook,
      onTest: handleTestWebhook,
      onDelete: handleDeleteWebhook,
    }),
    [
      beginEditWebhook,
      cancelEditWebhook,
      handleDeleteWebhook,
      handleSubmitWebhook,
      handleTestWebhook,
      handleToggleWebhook,
    ],
  );

  return {
    webhooks,
    editingId,
    editingHeaderNames,
    name,
    setName,
    url,
    setUrl,
    template,
    setTemplate,
    headersText,
    setHeadersText,
    clearHeaders,
    setClearHeaders,
    reloadWebhooks,
    beginEditWebhook,
    cancelEditWebhook,
    handleSubmitWebhook,
    handleCreateWebhook: handleSubmitWebhook,
    handleToggleWebhook,
    handleTestWebhook,
    handleDeleteWebhook,
    webhookForm,
    webhookActions,
  };
}
