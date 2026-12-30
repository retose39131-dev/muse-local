import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { useI18n } from "../lib/i18n";
import type { ViewId } from "../lib/navigation";
import { buildIterateSpacePrompt } from "../lib/space-prompts";
import type { LibraryFilter } from "./use-library";
import { usePinnedSpaces } from "./use-pinned-spaces";
import { useRealtimeEvents } from "./use-realtime-events";

export interface PrefillDraftRequest {
  id: number;
  text: string;
}

export interface UseShellSpaceStageOptions {
  activeView: ViewId;
  setActiveView: (view: ViewId) => void;
  setLibraryFilter: (filter: LibraryFilter) => void;
  onCloseMobileSidebar: () => void;
  onCloseMenu: () => void;
}

function readInitialSpaceId(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("space")?.trim();
  return raw || null;
}

function syncWindowSpaceQuery(spaceId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (spaceId) url.searchParams.set("space", spaceId);
    else url.searchParams.delete("space");
    if (url.toString() !== window.location.href) {
      window.history.replaceState(null, "", url.toString());
    }
  } catch {
    // Non-standard test URL.
  }
}

/**
 * Coordinates full-canvas Space workspaces, pinned Space Rail shortcuts, and
 * the global 411px side-by-side Main Chat pane (including the "+ Create space"
 * prefill flow without any template modal).
 */
export function useShellSpaceStage({
  activeView,
  setActiveView,
  setLibraryFilter,
  onCloseMobileSidebar,
  onCloseMenu,
}: UseShellSpaceStageOptions) {
  const { t } = useI18n();
  const pinned = usePinnedSpaces();
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(
    readInitialSpaceId,
  );
  const [fallbackSpace, setFallbackSpace] = useState<ArtifactDto | null>(null);
  const [sideChatOpen, setSideChatOpen] = useState(false);
  const [prefillDraft, setPrefillDraft] = useState<PrefillDraftRequest | null>(
    null,
  );
  const activeSpaceIdRef = useRef(activeSpaceId);
  activeSpaceIdRef.current = activeSpaceId;
  const prefillSeqRef = useRef(0);

  const activeSpace = useMemo(() => {
    if (!activeSpaceId) return null;
    return (
      pinned.spaces.find((item) => item.id === activeSpaceId) ??
      (fallbackSpace?.id === activeSpaceId ? fallbackSpace : null)
    );
  }, [activeSpaceId, fallbackSpace, pinned.spaces]);

  useEffect(() => {
    if (!activeSpaceId) return;
    const found = pinned.spaces.find((item) => item.id === activeSpaceId);
    if (found) {
      setFallbackSpace(found);
    } else if (pinned.loaded && !fallbackSpace) {
      setActiveSpaceId(null);
      syncWindowSpaceQuery(null);
    }
  }, [activeSpaceId, fallbackSpace, pinned.loaded, pinned.spaces]);

  useRealtimeEvents(["artifact.deleted"], (event) => {
    const deletedId =
      "artifactId" in event && typeof event.artifactId === "string"
        ? event.artifactId
        : null;
    if (deletedId && deletedId === activeSpaceIdRef.current) {
      setActiveSpaceId(null);
      setFallbackSpace(null);
      syncWindowSpaceQuery(null);
    }
  });

  useEffect(() => {
    if (activeView === "main" && sideChatOpen) {
      setSideChatOpen(false);
    }
  }, [activeView, sideChatOpen]);

  const openSpace = useCallback(
    (artifact: ArtifactDto) => {
      setFallbackSpace(artifact);
      setActiveSpaceId(artifact.id);
      setActiveView("library");
      setLibraryFilter("web");
      setSideChatOpen(false);
      onCloseMobileSidebar();
      onCloseMenu();
      syncWindowSpaceQuery(artifact.id);
      void pinned.recordSpaceOpen(artifact.id);
    },
    [
      onCloseMenu,
      onCloseMobileSidebar,
      pinned.recordSpaceOpen,
      setActiveView,
      setLibraryFilter,
    ],
  );

  const openSpaceById = useCallback(
    (spaceId: string): boolean => {
      const targetId = spaceId.trim();
      if (!targetId) return false;
      const found = pinned.spaces.find((item) => item.id === targetId);
      if (found) {
        openSpace(found);
        return true;
      }
      setActiveSpaceId(targetId);
      setActiveView("library");
      setLibraryFilter("web");
      setSideChatOpen(false);
      onCloseMobileSidebar();
      onCloseMenu();
      syncWindowSpaceQuery(targetId);
      void pinned.recordSpaceOpen(targetId);
      void pinned.refresh();
      return true;
    },
    [
      onCloseMenu,
      onCloseMobileSidebar,
      openSpace,
      pinned.recordSpaceOpen,
      pinned.refresh,
      pinned.spaces,
      setActiveView,
      setLibraryFilter,
    ],
  );

  const closeSpace = useCallback(() => {
    setActiveSpaceId(null);
    setFallbackSpace(null);
    syncWindowSpaceQuery(null);
  }, []);

  const toggleSideChat = useCallback(() => {
    setSideChatOpen((current) => !current);
  }, []);

  const openSideChatWithPrefill = useCallback((text: string) => {
    prefillSeqRef.current += 1;
    setSideChatOpen(true);
    setPrefillDraft({ id: prefillSeqRef.current, text });
  }, []);

  const startCreateSpaceFlow = useCallback(() => {
    setActiveSpaceId(null);
    setFallbackSpace(null);
    syncWindowSpaceQuery(null);
    setActiveView("library");
    setLibraryFilter("web");
    onCloseMobileSidebar();
    onCloseMenu();
    openSideChatWithPrefill(t("I want to create a Space about "));
  }, [
    onCloseMenu,
    onCloseMobileSidebar,
    openSideChatWithPrefill,
    setActiveView,
    setLibraryFilter,
    t,
  ]);

  const iterateSpace = useCallback(
    (artifact: ArtifactDto) => {
      setFallbackSpace(artifact);
      setActiveSpaceId(artifact.id);
      setActiveView("library");
      setLibraryFilter("web");
      onCloseMobileSidebar();
      onCloseMenu();
      syncWindowSpaceQuery(artifact.id);
      void pinned.recordSpaceOpen(artifact.id);
      openSideChatWithPrefill(buildIterateSpacePrompt(t, artifact, ""));
    },
    [
      onCloseMenu,
      onCloseMobileSidebar,
      openSideChatWithPrefill,
      pinned.recordSpaceOpen,
      setActiveView,
      setLibraryFilter,
      t,
    ],
  );

  const consumePrefillDraft = useCallback(() => {
    setPrefillDraft(null);
  }, []);

  const renameSpace = useCallback(
    async (artifactId: string, title: string) => {
      const updated = await pinned.updateSpace(artifactId, { title });
      if (updated && activeSpaceIdRef.current === updated.id) {
        setFallbackSpace(updated);
      }
      return updated;
    },
    [pinned.updateSpace],
  );

  const changeSpaceIcon = useCallback(
    async (artifactId: string, icon: SpaceIconId) => {
      const updated = await pinned.updateSpace(artifactId, { icon });
      if (updated && activeSpaceIdRef.current === updated.id) {
        setFallbackSpace(updated);
      }
      return updated;
    },
    [pinned.updateSpace],
  );

  const togglePinSpace = useCallback(
    async (artifact: ArtifactDto) => {
      const updated = await pinned.updateSpace(artifact.id, {
        pinned: artifact.pinned === false,
      });
      if (updated && activeSpaceIdRef.current === updated.id) {
        setFallbackSpace(updated);
      }
      return updated;
    },
    [pinned.updateSpace],
  );

  const deleteSpace = useCallback(
    async (artifactId: string) => {
      const ok = await pinned.deleteSpace(artifactId);
      if (ok && activeSpaceIdRef.current === artifactId) {
        setActiveSpaceId(null);
        setFallbackSpace(null);
        syncWindowSpaceQuery(null);
      }
      return ok;
    },
    [pinned.deleteSpace],
  );

  return {
    spaces: pinned.spaces,
    pinnedSpaces: pinned.pinnedSpaces,
    activeSpace,
    sideChatOpen,
    setSideChatOpen,
    prefillDraft,
    consumePrefillDraft,
    openSpace,
    openSpaceById,
    closeSpace,
    toggleSideChat,
    openSideChatWithPrefill,
    startCreateSpaceFlow,
    iterateSpace,
    renameSpace,
    changeSpaceIcon,
    togglePinSpace,
    deleteSpace,
  };
}
