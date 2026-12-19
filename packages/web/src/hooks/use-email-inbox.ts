import { useCallback, useEffect, useRef, useState } from "react";
import type { GmailInboxMessageDto } from "@muse/shared";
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
  const mountedRef = useRef(true);
  const loadedRef = useRef(false);

  const refresh = useCallback(async () => {
    const silent = loadedRef.current;
    setError(null);
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api.gmailInbox();
      if (!mountedRef.current) return;
      setConnected(result.connected);
      setMessages(result.messages.map(toMessageView));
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
  }, []);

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
  };
}
