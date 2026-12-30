import { useCallback, useMemo, useRef, useState } from "react";
import type { WebhookDto } from "@muse/shared";
import type { WebhookDraftInput } from "../lib/webhook-draft";

export interface UseWebhookFormStateOptions {
  onResetNotice?: () => void;
}

/** Manages draft form state for creating and editing notification webhooks. */
export function useWebhookFormState(options?: UseWebhookFormStateOptions) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingHeaderNames, setEditingHeaderNames] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [template, setTemplate] = useState("");
  const [headersText, setHeadersTextState] = useState("");
  const [clearHeaders, setClearHeaders] = useState(false);

  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;
  const onResetNoticeRef = useRef(options?.onResetNotice);
  onResetNoticeRef.current = options?.onResetNotice;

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

  const finishEdit = useCallback(() => {
    setEditingId(null);
    resetForm();
  }, [resetForm]);

  const clearEditingIfMatches = useCallback(
    (webhookId: string) => {
      if (editingIdRef.current === webhookId) {
        finishEdit();
      }
    },
    [finishEdit],
  );

  const beginEditWebhook = useCallback(
    (webhook: WebhookDto) => {
      setEditingId(webhook.id);
      setName(webhook.name);
      setUrl(webhook.url);
      setTemplate(webhook.template ?? "");
      setHeadersTextState("");
      setEditingHeaderNames(webhook.headerNames);
      setClearHeaders(false);
      onResetNoticeRef.current?.();
    },
    [],
  );

  const cancelEditWebhook = useCallback(() => {
    finishEdit();
    onResetNoticeRef.current?.();
  }, [finishEdit]);

  const draft = useMemo<WebhookDraftInput>(
    () => ({ editingId, name, url, template, headersText, clearHeaders }),
    [clearHeaders, editingId, headersText, name, template, url],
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

  return {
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
  };
}
