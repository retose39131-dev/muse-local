import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArtifactDto, ArtifactMetadataUpdateRequest } from "@muse/shared";
import { api } from "../lib/api";
import { isHtmlArtifact } from "../lib/artifacts";
import { useRealtimeEvents } from "./use-realtime-events";

function withDefaultPinned(artifact: ArtifactDto): ArtifactDto {
  return artifact.pinned === undefined
    ? { ...artifact, pinned: true }
    : artifact;
}

function finiteSortOrder(artifact: ArtifactDto): number | null {
  return typeof artifact.sortOrder === "number" &&
    Number.isFinite(artifact.sortOrder)
    ? artifact.sortOrder
    : null;
}

export function sortPinnedSpaces(spaces: readonly ArtifactDto[]): ArtifactDto[] {
  return spaces
    .filter((item) => item.pinned !== false)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aOrder = finiteSortOrder(a.item);
      const bOrder = finiteSortOrder(b.item);
      if (aOrder !== null && bOrder !== null && aOrder !== bOrder) {
        return aOrder - bOrder;
      }
      if ((aOrder !== null) !== (bOrder !== null)) {
        return aOrder !== null ? -1 : 1;
      }
      const createdDiff = b.item.createdAt.localeCompare(a.item.createdAt);
      if (createdDiff !== 0) return createdDiff;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

/**
 * Maintains the live collection of HTML Spaces so the Shell left Rail can
 * render pinned Space icons and open any Space as a full-canvas workspace.
 */
export function usePinnedSpaces() {
  const [spaces, setSpaces] = useState<ArtifactDto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const mountedRef = useRef(true);
  const seqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
    };
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      const result = await api.artifacts();
      if (!mountedRef.current || seq !== seqRef.current) return;
      setSpaces(result.artifacts.filter(isHtmlArtifact).map(withDefaultPinned));
    } catch {
      // Optional sidebar shortcut hydration.
    } finally {
      if (mountedRef.current && seq === seqRef.current) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useRealtimeEvents(
    ["artifact.published", "artifact.updated", "artifact.deleted"],
    () => {
      void refresh();
    },
  );

  const pinnedSpaces = useMemo(() => sortPinnedSpaces(spaces), [spaces]);

  const updateSpace = useCallback(
    async (
      artifactId: string,
      patch: ArtifactMetadataUpdateRequest,
    ): Promise<ArtifactDto | null> => {
      try {
        const res = await api.updateArtifact(artifactId, patch);
        if (!mountedRef.current) return null;
        const normalized = withDefaultPinned(res.artifact);
        if (isHtmlArtifact(normalized)) {
          seqRef.current += 1;
          setSpaces((current) =>
            current.some((item) => item.id === artifactId)
              ? current.map((item) => (item.id === artifactId ? normalized : item))
              : [normalized, ...current],
          );
        }
        return normalized;
      } catch {
        return null;
      }
    },
    [],
  );

  const recordSpaceOpen = useCallback(async (artifactId: string) => {
    try {
      const res = await api.recordArtifactOpen(artifactId);
      if (!mountedRef.current) return;
      const normalized = withDefaultPinned(res.artifact);
      seqRef.current += 1;
      setSpaces((current) =>
        current.some((item) => item.id === artifactId)
          ? current.map((item) => (item.id === artifactId ? normalized : item))
          : [normalized, ...current],
      );
    } catch {
      // Non-blocking recency update.
    }
  }, []);

  const deleteSpace = useCallback(async (artifactId: string): Promise<boolean> => {
    try {
      await api.deleteArtifact(artifactId);
      if (!mountedRef.current) return false;
      seqRef.current += 1;
      setSpaces((current) => current.filter((item) => item.id !== artifactId));
      return true;
    } catch {
      return false;
    }
  }, []);

  return {
    spaces,
    pinnedSpaces,
    loaded,
    refresh,
    updateSpace,
    recordSpaceOpen,
    deleteSpace,
  };
}
