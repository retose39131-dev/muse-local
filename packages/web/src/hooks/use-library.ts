import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArtifactDto } from "@muse/shared";
import { api } from "../lib/api";
import { isHtmlArtifact } from "../lib/artifacts";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import { normalizedAttachmentMime } from "../lib/attachments";
import { useRealtimeEvents } from "./use-realtime-events";

export type LibraryFilter =
  | "all"
  | "documents"
  | "web"
  | "images"
  | "videos"
  | "podcasts"
  | "system";

function matchesLibraryFilter(
  artifact: ArtifactDto,
  filter: LibraryFilter,
): boolean {
  if (filter === "all" || filter === "system") return true;
  const mime = normalizedAttachmentMime(artifact.mimeType);
  switch (filter) {
    case "documents":
      return (
        artifact.kind === "markdown" ||
        artifact.kind === "pdf" ||
        artifact.kind === "csv" ||
        mime === "text/markdown" ||
        mime === "application/pdf" ||
        mime === "text/csv"
      );
    case "web":
      return isHtmlArtifact(artifact);
    case "images":
      return artifact.kind === "image" || mime.startsWith("image/");
    case "videos":
      return artifact.kind === "video" || mime.startsWith("video/");
    case "podcasts":
      return (
        artifact.kind === "audio" ||
        mime.startsWith("audio/") ||
        artifact.fileName.toLowerCase().includes("podcast")
      );
  }
}

function matchesSearch(artifact: ArtifactDto, needle: string): boolean {
  if (!needle) return true;
  const lower = needle.toLowerCase();
  return (
    artifact.title.toLowerCase().includes(lower) ||
    artifact.fileName.toLowerCase().includes(lower)
  );
}

export function useLibrary(filter: LibraryFilter, searchQuery?: string) {
  const { t } = useI18n();
  const [artifacts, setArtifacts] = useState<ArtifactDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyBatch, setBusyBatch] = useState(false);
  const [preview, setPreview] = useState<ArtifactDto | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const effectiveSearch = (searchQuery ?? "").trim();
  const [debouncedSearch, setDebouncedSearch] = useState(effectiveSearch);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(effectiveSearch);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [effectiveSearch]);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const next = await api.artifacts(
        debouncedSearch ? { q: debouncedSearch } : {},
      );
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setArtifacts(next.artifacts);
    } catch (error) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) setLoading(false);
    }
  }, [debouncedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvents(
    ["artifact.published", "artifact.updated", "artifact.deleted"],
    () => {
      void load();
    },
  );

  const visible = useMemo(
    () =>
      artifacts.filter(
        (artifact) =>
          matchesLibraryFilter(artifact, filter) &&
          matchesSearch(artifact, effectiveSearch),
      ),
    [artifacts, filter, effectiveSearch],
  );

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const visibleIds = new Set(visible.map((item) => item.id));
      const next = new Set([...prev].filter((id) => visibleIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [visible]);

  const forgetArtifacts = useCallback((deletedIds: Set<string>) => {
    if (deletedIds.size === 0) return;
    setArtifacts((current) =>
      current.filter((item) => !deletedIds.has(item.id)),
    );
    setSelectedIds((current) => {
      const next = new Set([...current].filter((id) => !deletedIds.has(id)));
      return next;
    });
    setPreview((current) =>
      current && deletedIds.has(current.id) ? null : current,
    );
  }, []);

  const upsertArtifact = useCallback((updated: ArtifactDto) => {
    loadSeqRef.current += 1;
    setArtifacts((current) =>
      current.some((item) => item.id === updated.id)
        ? current.map((item) => (item.id === updated.id ? updated : item))
        : [updated, ...current],
    );
    setPreview((current) =>
      current && current.id === updated.id ? updated : current,
    );
  }, []);

  const toggleSelected = useCallback((artifactId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(artifactId)) next.delete(artifactId);
      else next.add(artifactId);
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedIds(new Set(visible.map((artifact) => artifact.id)));
  }, [visible]);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const handleDelete = useCallback(
    async (artifact: ArtifactDto): Promise<boolean> => {
      if (busyId) return false;
      setBusyId(artifact.id);
      setNotice(null);
      try {
        await api.deleteArtifact(artifact.id);
        if (!mountedRef.current) return false;
        loadSeqRef.current += 1;
        forgetArtifacts(new Set([artifact.id]));
        setNotice({
          kind: "ok",
          text: t("Deleted {title}.", { title: artifact.title }),
        });
        return true;
      } catch (error) {
        if (!mountedRef.current) return false;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        return false;
      } finally {
        if (mountedRef.current) setBusyId(null);
      }
    },
    [busyId, forgetArtifacts, t],
  );

  const handleDeleteMany = useCallback(
    async (targets: ArtifactDto[]) => {
      if (busyBatch || targets.length === 0) return;
      const unique = [...new Map(targets.map((item) => [item.id, item])).values()];
      setBusyBatch(true);
      setNotice(null);
      const deletedIds = new Set<string>();
      let lastDeletedTitle = "";
      let firstError: string | null = null;
      for (const target of unique) {
        try {
          await api.deleteArtifact(target.id);
          deletedIds.add(target.id);
          lastDeletedTitle = target.title;
        } catch (error) {
          if (firstError === null) firstError = translateError(errorMessage(error));
        }
      }
      if (!mountedRef.current) return;
      if (deletedIds.size > 0) loadSeqRef.current += 1;
      forgetArtifacts(deletedIds);
      if (firstError) {
        setNotice({ kind: "error", text: firstError });
      } else {
        setNotice({
          kind: "ok",
          text:
            deletedIds.size === 1
              ? t("Deleted {title}.", { title: lastDeletedTitle })
              : t("Deleted {count} artifacts.", { count: deletedIds.size }),
        });
      }
      setBusyBatch(false);
    },
    [busyBatch, forgetArtifacts, t],
  );

  const handleRename = useCallback(
    async (artifactId: string, title: string): Promise<ArtifactDto | null> => {
      setNotice(null);
      try {
        const result = await api.updateArtifact(artifactId, { title });
        if (!mountedRef.current) return null;
        upsertArtifact(result.artifact);
        return result.artifact;
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
        return null;
      }
    },
    [upsertArtifact],
  );

  return {
    artifacts,
    loading,
    busyId,
    busyBatch,
    preview,
    setPreview,
    selectedIds,
    toggleSelected,
    selectAllVisible,
    clearSelection,
    notice,
    visible,
    upsertArtifact,
    handleRename,
    handleDelete,
    handleDeleteMany,
  };
}
