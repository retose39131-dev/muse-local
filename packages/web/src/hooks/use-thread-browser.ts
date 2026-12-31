import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BrowserStateDto, RunDto } from "@muse/shared";
import { api } from "../lib/api";
import {
  browserIsAvailable,
  scopeBrowserStateForThread,
} from "../lib/browser-activity";
import { errorMessage } from "../lib/errors";

export interface ThreadBrowserController {
  browser: BrowserStateDto | null;
  browserLoaded: boolean;
  browserActionPending: boolean;
  takeoverBrowser: () => Promise<boolean>;
  releaseBrowser: () => Promise<boolean>;
  refreshBrowser: () => Promise<void>;
  applyRealtimeBrowser: (browser: BrowserStateDto) => void;
}

export function useThreadBrowser(
  threadId: string,
  {
    onError,
    onRunUpdate,
  }: {
    onError: (message: string | null) => void;
    onRunUpdate: (run: RunDto) => void;
  },
): ThreadBrowserController {
  const [browser, setBrowser] = useState<BrowserStateDto | null>(null);
  const [browserLoaded, setBrowserLoaded] = useState(false);
  const [browserActionPending, setBrowserActionPending] = useState(false);
  const mountedRef = useRef(true);
  const activeThreadIdRef = useRef(threadId);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const pendingActionThreadRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    activeThreadIdRef.current = threadId;
  }, [threadId]);

  const refreshBrowser = useCallback(async () => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const seq = ++requestSeqRef.current;
    try {
      const response = await api.browserState(threadId);
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        activeThreadIdRef.current !== threadId ||
        seq !== requestSeqRef.current
      ) {
        return;
      }
      setBrowser(scopeBrowserStateForThread(response.browser, threadId));
    } catch {
      // Browser state is optional; ignore unavailable Sandbox responses here.
    } finally {
      if (fetchAbortRef.current === controller) {
        fetchAbortRef.current = null;
      }
      if (
        !controller.signal.aborted &&
        mountedRef.current &&
        activeThreadIdRef.current === threadId &&
        seq === requestSeqRef.current
      ) {
        setBrowserLoaded(true);
      }
    }
  }, [threadId]);

  useEffect(() => {
    mountedRef.current = true;
    activeThreadIdRef.current = threadId;
    setBrowser(null);
    setBrowserLoaded(false);
    setBrowserActionPending(pendingActionThreadRef.current === threadId);
    void refreshBrowser();
    return () => {
      mountedRef.current = false;
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
      requestSeqRef.current += 1;
    };
  }, [refreshBrowser, threadId]);

  const browserAlive = browserIsAvailable(browser);
  useEffect(() => {
    if (!browserAlive) return;
    const timer = window.setInterval(() => {
      void refreshBrowser();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [browserAlive, refreshBrowser]);

  const applyRealtimeBrowser = useCallback(
    (next: BrowserStateDto) => {
      if (activeThreadIdRef.current !== threadId) return;
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
      requestSeqRef.current += 1;
      const scoped = scopeBrowserStateForThread(next, threadId);
      setBrowser(scoped);
      setBrowserLoaded(true);
      if (
        next.available &&
        next.activeThreadId !== threadId &&
        scoped.tabs.length > 1
      ) {
        void refreshBrowser();
      }
    },
    [refreshBrowser, threadId],
  );

  const runBrowserAction = useCallback(
    async (
      action: () => Promise<{ browser: BrowserStateDto; run?: RunDto | null }>,
      formatError: (caught: unknown) => string,
    ): Promise<boolean> => {
      if (pendingActionThreadRef.current === threadId) return false;
      pendingActionThreadRef.current = threadId;
      setBrowserActionPending(true);
      onError(null);
      try {
        const response = await action();
        if (mountedRef.current && activeThreadIdRef.current === threadId) {
          fetchAbortRef.current?.abort();
          fetchAbortRef.current = null;
          requestSeqRef.current += 1;
          setBrowser(scopeBrowserStateForThread(response.browser, threadId));
          setBrowserLoaded(true);
          if (response.run) onRunUpdate(response.run);
        }
        return true;
      } catch (caught) {
        if (mountedRef.current && activeThreadIdRef.current === threadId) {
          onError(formatError(caught));
        }
        return false;
      } finally {
        if (pendingActionThreadRef.current === threadId) {
          pendingActionThreadRef.current = null;
        }
        if (mountedRef.current && activeThreadIdRef.current === threadId) {
          setBrowserActionPending(false);
        }
      }
    },
    [onError, onRunUpdate, threadId],
  );

  const takeoverBrowser = useCallback(
    () =>
      runBrowserAction(
        () => api.takeoverBrowser({ threadId }),
        (caught) => errorMessage(caught, "Unable to start browser Takeover"),
      ),
    [runBrowserAction, threadId],
  );

  const releaseBrowser = useCallback(
    () =>
      runBrowserAction(
        () => api.releaseBrowser({ threadId }),
        (caught) =>
          errorMessage(caught, "Unable to hand the browser back to Muse"),
      ),
    [runBrowserAction, threadId],
  );

  return {
    browser,
    browserLoaded,
    browserActionPending,
    takeoverBrowser,
    releaseBrowser,
    refreshBrowser,
    applyRealtimeBrowser,
  };
}
