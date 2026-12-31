import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  deriveBrowserTaskState,
  findBrowserAnchorMessageId,
} from "../lib/browser-activity";
import { useBrowserThumbnail } from "./use-browser-thumbnail";
import { useMediaQuery } from "./use-media-query";
import type { ThreadChatController } from "./use-thread-chat";

export interface UseMainChatBrowserDockOptions {
  threadId: string;
  chat: ThreadChatController;
  assistantOpen: boolean;
  browserOpenNonce: number;
  onBrowserOpenNonceConsumed?: () => void;
  onBrowserDockChange?: (visible: boolean) => void;
}

export function useMainChatBrowserDock({
  threadId,
  chat,
  assistantOpen,
  browserOpenNonce,
  onBrowserOpenNonceConsumed,
  onBrowserDockChange,
}: UseMainChatBrowserDockOptions) {
  const [browserPanelOpen, setBrowserPanelOpen] = useState(false);
  const [browserModalOpen, setBrowserModalOpen] = useState(false);
  const [pendingBrowserOpenThread, setPendingBrowserOpenThread] = useState<
    string | null
  >(null);
  const isDesktopDock = useMediaQuery("(min-width: 1280px)");
  const activeRun = chat.state?.activeRun ?? null;
  const latestRun = chat.state?.latestRun ?? null;
  const messages = chat.state?.messages ?? [];
  const browser = chat.browser;
  const rawBrowserTask = deriveBrowserTaskState({
    browser,
    run: activeRun ?? latestRun,
    threadId,
    assistantOpen,
  });
  const anchorMessageId = findBrowserAnchorMessageId(messages, rawBrowserTask);
  const browserRunPresentAfterClear =
    rawBrowserTask.runId !== null &&
    (activeRun?.id === rawBrowserTask.runId ||
      latestRun?.id === rawBrowserTask.runId ||
      anchorMessageId !== null);
  const hidePreClearIdleBrowser =
    typeof chat.state?.clearedAfterMessageId === "number" &&
    rawBrowserTask.visible &&
    !rawBrowserTask.active &&
    !rawBrowserTask.takeover &&
    !browserRunPresentAfterClear;
  const browserTask = hidePreClearIdleBrowser
    ? { ...rawBrowserTask, visible: false }
    : rawBrowserTask;
  const browserTaskKey = browserTask.visible
    ? `${browserTask.runId ?? "none"}:${browserTask.takeover ? "takeover" : "run"}`
    : null;
  const showDockedBrowser =
    browserTask.visible && isDesktopDock && browserPanelOpen && !browserModalOpen;
  const rawThumbnail = useBrowserThumbnail(
    browserTask.runId,
    browserTask.visible && !browserTask.unavailable && browserTask.runId !== null,
  );
  const browserThumbnail = browserTask.runId
    ? rawThumbnail
    : { src: "", failed: true, onError: rawThumbnail.onError };

  const activeThreadIdRef = useRef(threadId);
  const browserEntryContextRef = useRef({
    desktopDock: isDesktopDock,
    hasSession: browserTask.visible,
  });

  useLayoutEffect(() => {
    activeThreadIdRef.current = threadId;
    browserEntryContextRef.current = {
      desktopDock: isDesktopDock,
      hasSession: browserTask.visible,
    };
  }, [threadId, isDesktopDock, browserTask.visible]);

  const openBrowserEntry = useCallback(() => {
    const { desktopDock, hasSession } = browserEntryContextRef.current;
    if (desktopDock && hasSession) {
      setBrowserPanelOpen(true);
      setBrowserModalOpen(false);
      return;
    }
    setBrowserModalOpen(true);
  }, []);

  useEffect(() => {
    setPendingBrowserOpenThread(null);
    setBrowserPanelOpen(false);
    setBrowserModalOpen(false);
  }, [threadId]);

  useEffect(() => {
    if (browserOpenNonce <= 0) return;
    setPendingBrowserOpenThread(activeThreadIdRef.current);
    onBrowserOpenNonceConsumed?.();
  }, [browserOpenNonce, onBrowserOpenNonceConsumed]);

  useEffect(() => {
    if (browserTaskKey !== null) return;
    setBrowserPanelOpen(false);
    setBrowserModalOpen(false);
  }, [browserTaskKey]);

  useEffect(() => {
    if (pendingBrowserOpenThread !== threadId || !chat.browserLoaded) return;
    setPendingBrowserOpenThread(null);
    openBrowserEntry();
  }, [pendingBrowserOpenThread, threadId, chat.browserLoaded, openBrowserEntry]);

  useEffect(() => {
    if (isDesktopDock) return;
    setBrowserPanelOpen(false);
  }, [isDesktopDock]);

  useEffect(() => {
    onBrowserDockChange?.(showDockedBrowser);
    return () => onBrowserDockChange?.(false);
  }, [onBrowserDockChange, showDockedBrowser]);

  const browserRun =
    activeRun &&
    (browserTask.active ||
      (browserTask.runId !== null && activeRun.id === browserTask.runId))
      ? activeRun
      : browserTask.visible &&
          latestRun &&
          (browserTask.runId === null || latestRun.id === browserTask.runId)
        ? latestRun
        : null;
  const showBrowserPanel = showDockedBrowser || browserModalOpen;

  const handleToggleModal = () => setBrowserModalOpen((open) => !open);

  const handleClosePanel = () => {
    if (browserModalOpen) setBrowserModalOpen(false);
    else setBrowserPanelOpen(false);
  };

  return {
    browserTask,
    anchorMessageId,
    browserThumbnail,
    browserRun,
    browserModalOpen,
    showBrowserPanel,
    openBrowserEntry,
    handleToggleModal,
    handleClosePanel,
  };
}
