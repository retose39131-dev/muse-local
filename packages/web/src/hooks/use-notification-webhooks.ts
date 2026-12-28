import { useCallback, useState, type FormEvent } from "react";
import type { WebhookDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import { parseHeadersInput } from "../lib/web-push-client";

export interface NotificationNotice {
  kind: "ok" | "error";
  text: string;
}

export interface UseNotificationWebhooksOptions {
  setBusy: (busy: string | null) => void;
  setNotice: (notice: NotificationNotice | null) => void;
  onLogsChanged: () => Promise<void> | void;
}

export function useNotificationWebhooks({
  setBusy,
  setNotice,
  onLogsChanged,
}: UseNotificationWebhooksOptions) {
  const { t } = useI18n();
  const [webhooks, setWebhooks] = useState<WebhookDto[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [template, setTemplate] = useState("");
  const [headersText, setHeadersText] = useState("");

  const reloadWebhooks = useCallback(async () => {
    const next = await api.webhooks();
    setWebhooks(next.webhooks);
  }, []);

  const handleCreateWebhook = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!name.trim() || !url.trim()) {
        setNotice({
          kind: "error",
          text: t("Webhook name and URL are required."),
        });
        return;
      }
      let headers: Record<string, string>;
      try {
        headers = parseHeadersInput(headersText);
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
        return;
      }
      setBusy("create-webhook");
      setNotice(null);
      try {
        await api.createWebhook({
          name: name.trim(),
          url: url.trim(),
          template: template.trim() ? template : null,
          headers,
        });
        setName("");
        setUrl("");
        setTemplate("");
        setHeadersText("");
        await reloadWebhooks();
        setNotice({
          kind: "ok",
          text: t("Webhook created. Auth headers are encrypted in the Vault."),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [headersText, name, reloadWebhooks, setBusy, setNotice, t, template, url],
  );

  const handleToggleWebhook = useCallback(
    async (webhook: WebhookDto) => {
      setBusy(`toggle-${webhook.id}`);
      setNotice(null);
      try {
        await api.updateWebhook(webhook.id, { enabled: !webhook.enabled });
        await reloadWebhooks();
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [reloadWebhooks, setBusy, setNotice],
  );

  const handleTestWebhook = useCallback(
    async (webhook: WebhookDto) => {
      setBusy(`test-${webhook.id}`);
      setNotice(null);
      try {
        const result = await api.testWebhook(webhook.id);
        await onLogsChanged();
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
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [onLogsChanged, setBusy, setNotice, t],
  );

  const handleDeleteWebhook = useCallback(
    async (webhook: WebhookDto) => {
      setBusy(`delete-${webhook.id}`);
      setNotice(null);
      try {
        await api.deleteWebhook(webhook.id);
        await reloadWebhooks();
        setNotice({
          kind: "ok",
          text: t("Webhook {name} removed.", { name: webhook.name }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [reloadWebhooks, setBusy, setNotice, t],
  );

  return {
    webhooks,
    name,
    setName,
    url,
    setUrl,
    template,
    setTemplate,
    headersText,
    setHeadersText,
    reloadWebhooks,
    handleCreateWebhook,
    handleToggleWebhook,
    handleTestWebhook,
    handleDeleteWebhook,
  };
}
