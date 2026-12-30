import { useCallback, useEffect, useRef } from "react";
import type { ViewId } from "../lib/navigation";
import type { ThreadsController } from "./use-threads";

export interface UseShellThreadActionsOptions {
  threads: ThreadsController;
  activeThreadId: string;
  setActiveThreadId: (id: string) => void;
  setActiveView: (view: ViewId) => void;
  setSettingsOpen: (open: boolean) => void;
  setPaletteOpen: (open: boolean) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setBrowserOpenNonce: (updater: (value: number) => number) => void;
  setComposerFocused: (focused: boolean) => void;
  openActivityDrawer: () => void;
  selectView: (view: ViewId) => void;
  handleSelectThread: (threadId: string) => void;
  closeSpace: () => void;
  setSideChatOpen: (open: boolean) => void;
  handleOpenArtifactHandled: () => void;
  handleFocusGoalHandled: () => void;
  handleOpenMemoryManagerHandled: () => void;
}

/**
 * Encapsulates Shell thread CRUD callbacks and window custom-event listeners
 * (`muse-open-browser`, `muse-open-activity`, `muse-composer-focus`, `muse-data-reset`).
 */
export function useShellThreadActions({
  threads,
  activeThreadId,
  setActiveThreadId,
  setActiveView,
  setSettingsOpen,
  setPaletteOpen,
  setMobileSidebarOpen,
  setBrowserOpenNonce,
  setComposerFocused,
  openActivityDrawer,
  selectView,
  handleSelectThread,
  closeSpace,
  setSideChatOpen,
  handleOpenArtifactHandled,
  handleFocusGoalHandled,
  handleOpenMemoryManagerHandled,
}: UseShellThreadActionsOptions) {
  const activeThreadIdRef = useRef(activeThreadId);
  activeThreadIdRef.current = activeThreadId;
  const { createSideThread, updateThread, deleteThread, refresh } = threads;

  useEffect(() => {
    const onOpenBrowser = () => {
      closeSpace();
      setActiveView("main");
      setSettingsOpen(false);
      setMobileSidebarOpen(false);
      setBrowserOpenNonce((value) => value + 1);
    };
    const onOpenActivity = () => openActivityDrawer();
    const onComposerFocus = (event: Event) => {
      const detail = (event as CustomEvent<{ focused?: boolean }>).detail;
      setComposerFocused(Boolean(detail?.focused));
    };
    window.addEventListener("muse-open-browser", onOpenBrowser);
    window.addEventListener("muse-open-activity", onOpenActivity);
    window.addEventListener("muse-composer-focus", onComposerFocus);
    return () => {
      window.removeEventListener("muse-open-browser", onOpenBrowser);
      window.removeEventListener("muse-open-activity", onOpenActivity);
      window.removeEventListener("muse-composer-focus", onComposerFocus);
    };
  }, [
    closeSpace,
    openActivityDrawer,
    setActiveView,
    setBrowserOpenNonce,
    setComposerFocused,
    setMobileSidebarOpen,
    setSettingsOpen,
  ]);

  useEffect(() => {
    const onReset = () => {
      void refresh();
      closeSpace();
      setSideChatOpen(false);
      setActiveThreadId("main");
      setActiveView("main");
      setSettingsOpen(false);
      setPaletteOpen(false);
      handleOpenArtifactHandled();
      handleFocusGoalHandled();
      handleOpenMemoryManagerHandled();
    };
    window.addEventListener("muse-data-reset", onReset);
    return () => window.removeEventListener("muse-data-reset", onReset);
  }, [
    closeSpace,
    handleFocusGoalHandled,
    handleOpenArtifactHandled,
    handleOpenMemoryManagerHandled,
    refresh,
    setActiveThreadId,
    setActiveView,
    setPaletteOpen,
    setSettingsOpen,
    setSideChatOpen,
  ]);

  const navigateView = useCallback(
    (view: ViewId) => {
      closeSpace();
      selectView(view);
    },
    [closeSpace, selectView],
  );

  const navigateThread = useCallback(
    (threadId: string) => {
      closeSpace();
      setSideChatOpen(false);
      handleSelectThread(threadId);
    },
    [closeSpace, handleSelectThread, setSideChatOpen],
  );

  const handleCreateSideThread = useCallback(() => {
    void createSideThread().then((thread) => {
      if (thread) navigateThread(thread.id);
    });
  }, [createSideThread, navigateThread]);

  const handleRenameThread = useCallback(
    (threadId: string, title: string) => {
      void updateThread(threadId, { title });
    },
    [updateThread],
  );

  const handleTogglePinThread = useCallback(
    (threadId: string, pinned: boolean) => {
      void updateThread(threadId, { pinned });
    },
    [updateThread],
  );

  const handleArchiveThread = useCallback(
    (threadId: string, archived: boolean) => {
      void updateThread(threadId, { archived }).then((thread) => {
        if (thread && archived && activeThreadIdRef.current === threadId) {
          navigateThread("main");
        }
        return thread;
      });
    },
    [navigateThread, updateThread],
  );

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      void deleteThread(threadId).then((deleted) => {
        if (deleted && activeThreadIdRef.current === threadId) {
          navigateThread("main");
        }
        return deleted;
      });
    },
    [deleteThread, navigateThread],
  );

  return {
    navigateView,
    navigateThread,
    handleCreateSideThread,
    handleRenameThread,
    handleTogglePinThread,
    handleArchiveThread,
    handleDeleteThread,
  };
}
