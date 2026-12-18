import { useCallback, useEffect, useMemo, useState } from "react";
import type { ArtifactDto, ArtifactKind } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export type LibraryFilter =
  | "all"
  | "documents"
  | "web"
  | "images"
  | "videos"
  | "podcasts"
  | "system";

function matchesFilter(artifact: ArtifactDto, filter: LibraryFilter): boolean {
  if (filter === "all" || filter === "system") return true;
  const mime = artifact.mimeType.toLowerCase();
  switch (filter) {
    case "documents":
      return (
        artifact.kind === "markdown" ||
        artifact.kind === "pdf" ||
        artifact.kind === "csv"
      );
    case "web":
      return artifact.kind === "code" || mime.includes("html");
    case "images":
      return artifact.kind === "image" || mime.startsWith("image/");
    case "videos":
      return mime.startsWith("video/");
    case "podcasts":
      return (
        mime.startsWith("audio/") ||
        artifact.fileName.toLowerCase().includes("podcast")
      );
  }
}

export function useLibrary(filter: LibraryFilter) {
  const { t } = useI18n();
  const [artifacts, setArtifacts] = useState<ArtifactDto[]>([]);
  const [kindFilter, setKindFilter] = useState<"" | ArtifactKind>("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<ArtifactDto | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.artifacts({
        ...(kindFilter ? { kind: kindFilter } : {}),
        ...(search.trim() ? { q: search.trim() } : {}),
      });
      setArtifacts(next.artifacts);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, [kindFilter, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(
    () => artifacts.filter((artifact) => matchesFilter(artifact, filter)),
    [artifacts, filter],
  );

  const handleDelete = useCallback(
    async (artifact: ArtifactDto) => {
      if (busyId) return;
      setBusyId(artifact.id);
      setNotice(null);
      try {
        await api.deleteArtifact(artifact.id);
        setArtifacts((current) =>
          current.filter((item) => item.id !== artifact.id),
        );
        setPreview((current) =>
          current?.id === artifact.id ? null : current,
        );
        setNotice({
          kind: "ok",
          text: t("Deleted {title}.", { title: artifact.title }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, t],
  );

  return {
    artifacts,
    kindFilter,
    setKindFilter,
    search,
    setSearch,
    loading,
    busyId,
    preview,
    setPreview,
    notice,
    load,
    visible,
    handleDelete,
  };
}
