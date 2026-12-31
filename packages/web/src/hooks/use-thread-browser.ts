import { useCallback, useEffect, useRef, useState } from "react";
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
  activeThreadIdRef.current = threadId;

  const refreshBrowser = useCallback(async () => {
    try {
      const response = await api.browserState(threadId);
      if (mountedRef.current && activeThreadIdRef.current === threadId) {
        setBrowser(scopeBrowserStateForThread(response.browser, threadId));
      }
    } catch {
      // Browser state is optional; ignore unavailable Sandbox responses here.
    } finally {
      if (mountedRef.current && activeThreadIdRef.current === threadId) {
        setBrowserLoaded(true);
      }
    }
  }, [threadId]);

  useEffect(() => {
    mountedRef.current = true;
    setBrowser(null);
    setBrowserLoaded(false);
    void refreshBrowser();
    return () => {
      mountedRef.current = false;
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
      const scoped = scopeBrowserStateForThread(next, threadId);
      setBrowser(scoped);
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

  const takeoverBrowser = useCallback(async (): Promise<boolean> => {
    if (browserActionPending) return false;
    setBrowserActionPending(true);
    onError(null);
    try {
      const response = await api.takeoverBrowser({ threadId });
      if (mountedRef.current && activeThreadIdRef.current === threadId) {
        setBrowser(scopeBrowserStateForThread(response.browser, threadId));
        if (response.run) onRunUpdate(response.run);
      }
      return true;
    } catch (caught) {
      if (mountedRef.current && activeThreadIdRef.current === threadId) {
        onError(errorMessage(caught, "Unable to start browser Takeover"));
      }
      return false;
    } finally {
      if (mountedRef.current) setBrowserActionPending(false);
    }
  }, [browserActionPending, onError, onRunUpdate, threadId]);

  const releaseBrowser = useCallback(async (): Promise<boolean> => {
    if (browserActionPending) return false;
    setBrowserActionPending(true);
    onError(null);
    try {
      const response = await api.releaseBrowser({ threadId });
      if (mountedRef.current && activeThreadIdRef.current === threadId) {
        setBrowser(scopeBrowserStateForThread(response.browser, threadId));
        if (response.run) onRunUpdate(response.run);
      }
      return true;
    } catch (caught) {
      if (mountedRef.current && activeThreadIdRef.current === threadId) {
        onError(errorMessage(caught, "Unable to hand the browser back to Muse"));
      }
      return false;
    } finally {
      if (mountedRef.current) setBrowserActionPending(false);
    }
  }, [browserActionPending, onError, onRunUpdate, threadId]);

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
