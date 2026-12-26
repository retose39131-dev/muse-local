import { useCallback, useEffect, useRef, useState } from "react";
import { deriveBrowserTaskState } from "../lib/browser-activity";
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
  const [pendingBrowserOpen, setPendingBrowserOpen] = useState(false);
  const isDesktopDock = useMediaQuery("(min-width: 1280px)");
  const activeRun = chat.state?.activeRun ?? null;
  const latestRun = chat.state?.latestRun ?? null;
  const browser = chat.browser;
  const browserTask = deriveBrowserTaskState({
    browser,
    run: activeRun ?? latestRun,
    threadId,
    assistantOpen,
  });
  const browserTaskKey = browserTask.visible
    ? `${browserTask.runId ?? "none"}:${browserTask.takeover ? "takeover" : "run"}`
    : null;
  const showDockedBrowser =
    browserTask.visible && isDesktopDock && browserPanelOpen && !browserModalOpen;
  const browserThumbnail = useBrowserThumbnail(
    browserTask.runId,
    browserTask.visible && !browserTask.unavailable,
  );

  const browserEntryContextRef = useRef({
    desktopDock: isDesktopDock,
    hasSession: browserTask.visible,
  });
  browserEntryContextRef.current = {
    desktopDock: isDesktopDock,
    hasSession: browserTask.visible,
  };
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
    if (browserOpenNonce <= 0) return;
    setPendingBrowserOpen(true);
    onBrowserOpenNonceConsumed?.();
  }, [browserOpenNonce, onBrowserOpenNonceConsumed]);

  useEffect(() => {
    if (browserTaskKey !== null) return;
    setBrowserPanelOpen(false);
    setBrowserModalOpen(false);
  }, [browserTaskKey]);

  useEffect(() => {
    if (!pendingBrowserOpen || !chat.browserLoaded) return;
    setPendingBrowserOpen(false);
    openBrowserEntry();
  }, [pendingBrowserOpen, chat.browserLoaded, openBrowserEntry]);

  useEffect(() => {
    if (isDesktopDock) return;
    setBrowserPanelOpen(false);
  }, [isDesktopDock]);

  useEffect(() => {
    onBrowserDockChange?.(showDockedBrowser);
    return () => onBrowserDockChange?.(false);
  }, [onBrowserDockChange, showDockedBrowser]);

  const browserRun = activeRun ?? (browserTask.visible ? latestRun : null);
  const showBrowserPanel = showDockedBrowser || browserModalOpen;

  const handleToggleModal = () => setBrowserModalOpen((open) => !open);

  const handleClosePanel = () => {
    if (browserModalOpen) setBrowserModalOpen(false);
    else setBrowserPanelOpen(false);
  };

  return {
    browserTask,
    browserThumbnail,
    browserRun,
    browserModalOpen,
    showBrowserPanel,
    openBrowserEntry,
    handleToggleModal,
    handleClosePanel,
  };
}
