import { useCallback, useEffect, useRef, useState } from "react";
import type {
  GmailInboxMessageDto,
  GmailMessageDetailDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import type { EmailInboxItem } from "../lib/email-inbox";
import { localeCode } from "../lib/i18n";

export interface EmailInboxController {
  connected: boolean;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  messages: EmailInboxItem[];
  refresh: () => Promise<void>;
  loadMessageDetail: (
    messageId: string,
    options?: { force?: boolean },
  ) => Promise<void>;
  cancelDetailLoad: () => void;
  loadingDetailId: string | null;
  detailError: string | null;
}

function formatEmailTime(raw: string | null): string {
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString(localeCode(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toMessageView(message: GmailInboxMessageDto): EmailInboxItem {
  return {
    id: message.id,
    sender: message.sender,
    subject: message.subject,
    preview: message.snippet,
    time: formatEmailTime(message.date),
  };
}

function toDetailView(message: GmailMessageDetailDto): EmailInboxItem {
  return {
    id: message.id,
    sender: message.sender,
    subject: message.subject,
    preview: message.snippet,
    body: message.body,
    time: formatEmailTime(message.date),
    ...(message.to ? { to: message.to } : {}),
    ...(message.cc ? { cc: message.cc } : {}),
    redacted: message.redacted,
    redactionNotice: message.redactionNotice,
  };
}

function mergeMessageDetail(
  base: EmailInboxItem,
  detail: EmailInboxItem,
): EmailInboxItem {
  return {
    ...base,
    ...detail,
    time: detail.time || base.time,
    preview: detail.preview || base.preview,
  };
}

export function useEmailInbox({
  enabled,
}: {
  enabled: boolean;
}): EmailInboxController {
  const [connected, setConnected] = useState(false);
  const [messages, setMessages] = useState<EmailInboxItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const loadedRef = useRef(false);
  const detailCacheRef = useRef(new Map<string, EmailInboxItem>());
  const accountEmailRef = useRef<string | null>(null);
  const detailRequestTokenRef = useRef(0);

  const applyCachedDetails = useCallback(
    (items: EmailInboxItem[]): EmailInboxItem[] => {
      const cache = detailCacheRef.current;
      return items.map((item) => {
        const detail = cache.get(item.id);
        return detail ? mergeMessageDetail(item, detail) : item;
      });
    },
    [],
  );

  const refresh = useCallback(async () => {
    const silent = loadedRef.current;
    setError(null);
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api.gmailInbox();
      if (!mountedRef.current) return;
      if (!result.connected || accountEmailRef.current !== result.accountEmail) {
        detailCacheRef.current.clear();
      }
      accountEmailRef.current = result.accountEmail;
      setConnected(result.connected);
      setMessages(applyCachedDetails(result.messages.map(toMessageView)));
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current) {
        loadedRef.current = true;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [applyCachedDetails]);

  const cancelDetailLoad = useCallback(() => {
    detailRequestTokenRef.current += 1;
    setLoadingDetailId(null);
    setDetailError(null);
  }, []);

  const loadMessageDetail = useCallback(
    async (messageId: string, options: { force?: boolean } = {}) => {
      const cached = options.force
        ? undefined
        : detailCacheRef.current.get(messageId);
      if (cached) {
        detailRequestTokenRef.current += 1;
        setLoadingDetailId(null);
        setDetailError(null);
        setMessages((current) =>
          current.map((item) =>
            item.id === messageId ? mergeMessageDetail(item, cached) : item,
          ),
        );
        return;
      }
      detailRequestTokenRef.current += 1;
      const token = detailRequestTokenRef.current;
      setLoadingDetailId(messageId);
      setDetailError(null);
      try {
        const result = await api.gmailMessage(messageId);
        if (!mountedRef.current) return;
        const detailView = toDetailView(result.message);
        detailCacheRef.current.set(messageId, detailView);
        if (detailRequestTokenRef.current === token) {
          setMessages((current) =>
            current.map((item) =>
              item.id === messageId
                ? mergeMessageDetail(item, detailView)
                : item,
            ),
          );
        }
      } catch (caught) {
        if (!mountedRef.current) return;
        if (detailRequestTokenRef.current === token) {
          setDetailError(errorMessage(caught));
        }
      } finally {
        if (mountedRef.current && detailRequestTokenRef.current === token) {
          setLoadingDetailId(null);
        }
      }
    },
    [],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const recheck = () => void refresh();
    window.addEventListener("focus", recheck);
    window.addEventListener("muse-settings-closed", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      window.removeEventListener("muse-settings-closed", recheck);
    };
  }, [enabled, refresh]);

  return {
    connected,
    loading: loading || (enabled && !loadedRef.current && !error),
    refreshing,
    error,
    messages,
    refresh,
    loadMessageDetail,
    cancelDetailLoad,
    loadingDetailId,
    detailError,
  };
}
