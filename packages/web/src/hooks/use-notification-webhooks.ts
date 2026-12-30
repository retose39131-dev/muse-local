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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingHeaderNames, setEditingHeaderNames] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [template, setTemplate] = useState("");
  const [headersText, setHeadersTextState] = useState("");
  const [clearHeaders, setClearHeaders] = useState(false);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const localBusyRef = useRef<string | null>(null);
  const busyRef = sharedBusyRef ?? localBusyRef;
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const setHeadersText = useCallback((value: string) => {
    setHeadersTextState(value);
    if (value.trim().length > 0) setClearHeaders(false);
  }, []);

  const resetForm = useCallback(() => {
    setName("");
    setUrl("");
    setTemplate("");
    setHeadersTextState("");
    setEditingHeaderNames([]);
    setClearHeaders(false);
  }, []);

  const beginEditWebhook = useCallback((webhook: WebhookDto) => {
    setEditingId(webhook.id);
    setName(webhook.name);
    setUrl(webhook.url);
    setTemplate(webhook.template ?? "");
    setHeadersTextState("");
    setEditingHeaderNames(webhook.headerNames);
    setClearHeaders(false);
    setNotice(null);
  }, [setNotice]);

  const cancelEditWebhook = useCallback(() => {
    setEditingId(null);
    resetForm();
    setNotice(null);
  }, [resetForm, setNotice]);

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
      const validation = validateWebhookDraft(
        { editingId, name, url, template, headersText, clearHeaders },
        t,
      );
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
          setEditingId(null);
          resetForm();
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
    [
      clearHeaders,
      editingId,
      headersText,
      name,
      reloadWebhooks,
      resetForm,
      runMutation,
      setNotice,
      t,
      template,
      url,
    ],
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
        if (editingIdRef.current === webhook.id) {
          setEditingId(null);
          resetForm();
        }
        await reloadWebhooks();
        if (!mountedRef.current) return;
        setNotice({
          kind: "ok",
          text: t("Webhook {name} removed.", { name: webhook.name }),
        });
      }),
    [reloadWebhooks, resetForm, runMutation, setNotice, t],
  );

  const webhookForm = useMemo(
    () => ({
      editingId,
      editingHeaderNames,
      name,
      onNameChange: setName,
      url,
      onUrlChange: setUrl,
      template,
      onTemplateChange: setTemplate,
      headersText,
      onHeadersTextChange: setHeadersText,
      clearHeaders,
      onClearHeadersChange: setClearHeaders,
    }),
    [
      clearHeaders,
      editingHeaderNames,
      editingId,
      headersText,
      name,
      setHeadersText,
      template,
      url,
    ],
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
