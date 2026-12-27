import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BrowserStateDto,
  MainChatStateResponse,
  RunDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import {
  applyHttpRunUpdate,
  applyThreadRealtimeEvent,
  type ThreadRealtimeEvent,
} from "../lib/thread-chat-reducer";
import {
  useThreadChatActions,
  type ThreadChatActions,
} from "./use-thread-actions";
import { useThreadBrowser } from "./use-thread-browser";
import {
  useThreadRealtime,
  type ConnectionState,
} from "./use-thread-realtime";

export type { ConnectionState };

export interface ThreadChatController extends ThreadChatActions {
  state: MainChatStateResponse | null;
  loading: boolean;
  error: string | null;
  connection: ConnectionState;
  browser: BrowserStateDto | null;
  browserLoaded: boolean;
  browserActionPending: boolean;
  takeoverBrowser: () => Promise<boolean>;
  releaseBrowser: () => Promise<boolean>;
  refreshBrowser: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function useThreadChat(threadId: string): ThreadChatController {
  const [state, setState] = useState<MainChatStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await api.threadState(threadId);
      if (!mountedRef.current) return;
      setState(next);
      setError(null);
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(errorMessage(caught, "Unable to load Thread"));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [threadId]);

  const handleBrowserRunUpdate = useCallback((incoming: RunDto) => {
    setState((current) =>
      current ? applyHttpRunUpdate(current, incoming) : current,
    );
  }, []);
  const {
    browser,
    browserLoaded,
    browserActionPending,
    takeoverBrowser,
    releaseBrowser,
    refreshBrowser,
    applyRealtimeBrowser,
  } = useThreadBrowser(threadId, {
    onError: setError,
    onRunUpdate: handleBrowserRunUpdate,
  });

  useEffect(() => {
    mountedRef.current = true;
    setState(null);
    setLoading(true);
    setError(null);
    void refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh, threadId]);

  const handleRealtimeEvent = useCallback(
    (event: ThreadRealtimeEvent) => {
      if (event.type === "browser.updated") {
        if (event.browser) applyRealtimeBrowser(event.browser);
        return;
      }
      if (event.threadId !== undefined && event.threadId !== threadId) {
        return;
      }
      setState((current) =>
        current ? applyThreadRealtimeEvent(current, event) : current,
      );
    },
    [applyRealtimeBrowser, threadId],
  );
  const connection = useThreadRealtime(threadId, {
    onEvent: handleRealtimeEvent,
    onOpen: () => {
      void refresh();
      void refreshBrowser();
    },
  });

  const actions = useThreadChatActions({
    threadId,
    state,
    setState,
    setError,
  });

  return {
    state,
    loading,
    error,
    connection,
    browser,
    browserLoaded,
    browserActionPending,
    takeoverBrowser,
    releaseBrowser,
    refreshBrowser,
    refresh,
    ...actions,
  };
}
