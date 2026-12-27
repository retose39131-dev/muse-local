import { useCallback, useEffect, useRef, useState } from "react";
import type { BrowserStateDto, RunDto } from "@muse/shared";
import { api } from "../lib/api";
import { browserIsAvailable } from "../lib/browser-activity";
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

  const refreshBrowser = useCallback(async () => {
    try {
      const response = await api.browserState(threadId);
      if (mountedRef.current) setBrowser(response.browser);
    } catch {
      // Browser state is optional; ignore unavailable Sandbox responses here.
    } finally {
      if (mountedRef.current) setBrowserLoaded(true);
    }
  }, [threadId]);

  useEffect(() => {
    mountedRef.current = true;
    setBrowserLoaded(false);
    void refreshBrowser();
    return () => {
      mountedRef.current = false;
    };
  }, [refreshBrowser]);

  const browserAlive = browserIsAvailable(browser);
  useEffect(() => {
    if (!browserAlive) return;
    const timer = window.setInterval(() => {
      void refreshBrowser();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [browserAlive, refreshBrowser]);

  const applyRealtimeBrowser = useCallback((next: BrowserStateDto) => {
    setBrowser(next);
  }, []);

  const takeoverBrowser = useCallback(async (): Promise<boolean> => {
    if (browserActionPending) return false;
    setBrowserActionPending(true);
    onError(null);
    try {
      const response = await api.takeoverBrowser({ threadId });
      setBrowser(response.browser);
      if (response.run) onRunUpdate(response.run);
      return true;
    } catch (caught) {
      onError(errorMessage(caught, "Unable to start browser Takeover"));
      return false;
    } finally {
      setBrowserActionPending(false);
    }
  }, [browserActionPending, onError, onRunUpdate, threadId]);

  const releaseBrowser = useCallback(async (): Promise<boolean> => {
    if (browserActionPending) return false;
    setBrowserActionPending(true);
    onError(null);
    try {
      const response = await api.releaseBrowser({ threadId });
      setBrowser(response.browser);
      if (response.run) onRunUpdate(response.run);
      return true;
    } catch (caught) {
      onError(errorMessage(caught, "Unable to hand the browser back to Muse"));
      return false;
    } finally {
      setBrowserActionPending(false);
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
