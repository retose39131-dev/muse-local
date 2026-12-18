import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  File as FileIcon,
  FileText,
  Folder,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import {
  ARTIFACT_KINDS,
  type ArtifactDto,
  type ArtifactKind,
  type SandboxDirectoryEntry,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n, localeCode } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import {
  ARTIFACT_KIND_LABELS,
  ArtifactPreviewModal,
} from "../artifact-preview";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

export type LibraryFilter =
  | "all"
  | "documents"
  | "web"
  | "images"
  | "videos"
  | "podcasts"
  | "system";

const FILTER_TITLES: Record<LibraryFilter, string> = {
  all: "All artifacts",
  documents: "Documents",
  web: "Web artifacts",
  images: "Images",
  videos: "Videos",
  podcasts: "Podcasts",
  system: "System files",
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function formatBytes(size: number | null): string {
  if (size === null) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(localeCode(), { month: "short", day: "numeric" });
}

function matchesFilter(artifact: ArtifactDto, filter: LibraryFilter): boolean {
  if (filter === "all" || filter === "system") return true;
  const mime = artifact.mimeType.toLowerCase();
  switch (filter) {
    case "documents":
      return artifact.kind === "markdown" || artifact.kind === "pdf" || artifact.kind === "csv";
    case "web":
      return artifact.kind === "code" || mime.includes("html");
    case "images":
      return artifact.kind === "image" || mime.startsWith("image/");
    case "videos":
      return mime.startsWith("video/");
    case "podcasts":
      return mime.startsWith("audio/") || artifact.fileName.toLowerCase().includes("podcast");
  }
}

function ArtifactGridCard({
  artifact,
  onOpen,
  onDelete,
  deleting,
}: {
  artifact: ArtifactDto;
  onOpen: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const { t } = useI18n();
  const [snippet, setSnippet] = useState<string | null>(null);

  useEffect(() => {
    if (
      artifact.kind !== "markdown" &&
      artifact.kind !== "code" &&
      artifact.kind !== "csv"
    ) {
      return;
    }
    let cancelled = false;
    api
      .artifactText(artifact.id)
      .then((text) => {
        if (!cancelled) setSnippet(text.slice(0, 320));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [artifact.id, artifact.kind]);

  return (
    <article
      data-testid="library-artifact-card"
      data-artifact-id={artifact.id}
      data-kind={artifact.kind}
      data-mime={artifact.mimeType}
      className="group flex min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(17,24,39,0.06)] ring-1 ring-black/[0.05] transition hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-20px_rgba(17,24,39,0.3)] dark:bg-white/[0.04] dark:ring-white/10"
    >
      <button
        type="button"
        data-testid="library-artifact-card-open"
        onClick={onOpen}
        className="block w-full text-left"
      >
        <div
          className={cn(
            "relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden",
            artifact.kind === "markdown" && "bg-[#F8F5EF]",
            artifact.kind === "code" && "bg-[#1E293B]",
            artifact.kind === "image" && "bg-[#EEF2F7]",
            artifact.kind === "csv" && "bg-[#F0FDF4]",
            artifact.kind === "pdf" && "bg-[#FEF2F2]",
            artifact.kind === "other" && "bg-[#F3F4F6]",
          )}
        >
          {artifact.kind === "image" ? (
            <img
              src={api.artifactContentUrl(artifact.id)}
              alt={artifact.title}
              className="h-full w-full object-cover"
            />
          ) : artifact.kind === "markdown" ? (
            <div className="h-full w-full overflow-hidden p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9A7B4F]">
                {artifact.title.slice(0, 40)}
              </p>
              <p className="mt-2 line-clamp-4 font-serif text-[19px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#1F2937]">
                {snippet?.replace(/^#+\s*/gm, "").trim() || artifact.title}
              </p>
            </div>
          ) : artifact.kind === "code" ? (
            <pre className="muse-scrollbar h-full w-full overflow-hidden whitespace-pre-wrap p-4 font-mono text-[9.5px] leading-4 text-emerald-200/90">
              {snippet || artifact.fileName}
            </pre>
          ) : artifact.kind === "csv" ? (
            <div className="h-full w-full p-4">
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: 9 }).map((_, index) => (
                  <span
                    key={index}
                    className="h-4 rounded bg-emerald-200/60"
                    style={{ opacity: 0.45 + (index % 3) * 0.18 }}
                  />
                ))}
              </div>
              <p className="mt-3 line-clamp-2 font-mono text-[10px] text-emerald-800">
                {snippet || artifact.title}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5 text-[#9CA3AF]">
              <FileText className="h-9 w-9" strokeWidth={1.4} />
              <span className="text-[10.5px] uppercase tracking-[0.14em]">
                {artifact.kind}
              </span>
            </div>
          )}
        </div>
      </button>
      <div className="flex items-center gap-2.5 p-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F4F6] text-[#4B5563] dark:bg-white/10 dark:text-zinc-300">
          {artifact.kind === "image" ? (
            <ImageIcon className="h-4 w-4" />
          ) : (
            <FileText className="h-4 w-4" />
          )}
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left"
        >
          <span className="block truncate text-[13px] font-semibold text-[#111827] dark:text-zinc-100">
            {artifact.title}
          </span>
          <span className="mt-0.5 block truncate text-[10.5px] text-[#9CA3AF]">
            {t("Artifact")} · {formatDate(artifact.createdAt)} · {formatBytes(artifact.size)}
          </span>
        </button>
        <a
          data-testid="library-artifact-card-download"
          href={api.artifactContentUrl(artifact.id, true)}
          download={artifact.fileName}
          aria-label={`${t("Download")} ${artifact.title}`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#9CA3AF] transition hover:bg-[#F3F4F6] hover:text-[#111827] dark:hover:bg-white/10"
        >
          <Download className="h-3.5 w-3.5" />
        </a>
        <button
          type="button"
          data-testid="library-artifact-card-delete"
          aria-label={`${t("Delete")} ${artifact.title}`}
          disabled={deleting}
          onClick={onDelete}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#9CA3AF] transition hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}

function SystemFilesBrowser() {
  const { t } = useI18n();
  const [path, setPath] = useState(".");
  const [entries, setEntries] = useState<SandboxDirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ path: string; content: string; truncated: boolean } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.sandboxFiles(target);
      setEntries(result.entries);
      setPath(result.path);
    } catch (caught) {
      setError(errorMessage(caught));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(".");
  }, [load]);

  const openFile = async (entryPath: string) => {
    setSelectedFile(entryPath);
    setPreview(null);
    setPreviewError(null);
    try {
      const result = await api.sandboxFileContent(entryPath);
      setPreview({ path: result.path, content: result.content, truncated: result.truncated });
    } catch (caught) {
      setPreviewError(errorMessage(caught));
    }
  };

  const goUp = () => {
    if (path === "." || path === "") return;
    const parts = path.split("/").filter(Boolean);
    parts.pop();
    const next = parts.length > 0 ? parts.join("/") : ".";
    setSelectedFile(null);
    setPreview(null);
    void load(next);
  };

  return (
    <div data-testid="system-files-browser" className="mt-5">
      <div className="flex items-center gap-2">
        {path !== "." ? (
          <button
            type="button"
            data-testid="system-files-up"
            onClick={goUp}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#F3F4F6] px-2.5 text-[11.5px] font-medium text-[#4B5563] hover:bg-[#E5E7EB] dark:bg-white/10 dark:text-zinc-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t("Up")}
          </button>
        ) : null}
        <span className="font-mono text-[11.5px] text-[#6B7280] dark:text-zinc-400">
          /{path === "." ? "" : path}
        </span>
        <button
          type="button"
          aria-label={t("Refresh")}
          onClick={() => void load(path)}
          className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6B7280] hover:bg-[#F3F4F6] dark:hover:bg-white/10"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      {error ? (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          {error}
        </p>
      ) : null}
      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="overflow-hidden rounded-2xl bg-[#F3F4F6] dark:bg-white/[0.05]">
          {loading ? (
            <p className="px-3 py-5 text-[12px] text-[#9CA3AF]">{t("Loading…")}</p>
          ) : entries.length === 0 ? (
            <p className="px-3 py-8 text-center text-[12px] text-[#9CA3AF]">
              {t("This folder is empty.")}
            </p>
          ) : (
            <div className="divide-y divide-white/70 dark:divide-white/10">
              {entries.map((entry) => {
                const entryPath =
                  path === "." ? entry.name : `${path}/${entry.name}`;
                const isDir = entry.kind === "directory";
                return (
                  <button
                    key={entry.name}
                    type="button"
                    data-testid="system-file-entry"
                    data-kind={entry.kind}
                    data-path={entryPath}
                    onClick={() => {
                      if (isDir) {
                        setSelectedFile(null);
                        setPreview(null);
                        void load(entryPath);
                      } else {
                        void openFile(entryPath);
                      }
                    }}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition hover:bg-white/70 dark:hover:bg-white/[0.06]",
                      selectedFile === entryPath && "bg-white dark:bg-white/[0.08]",
                    )}
                  >
                    {isDir ? (
                      <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                    ) : (
                      <FileIcon className="h-4 w-4 shrink-0 text-[#6B7280]" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#111827] dark:text-zinc-100">
                      {entry.name}
                    </span>
                    {!isDir ? (
                      <span className="shrink-0 text-[10.5px] text-[#9CA3AF]">
                        {formatBytes(entry.size)}
                      </span>
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div
          data-testid="system-file-preview"
          className="min-h-[220px] rounded-2xl bg-[#111827] p-4 text-[12px] text-zinc-100"
        >
          {selectedFile ? (
            previewError ? (
              <p className="text-red-300">{previewError}</p>
            ) : preview ? (
              <>
                <p className="mb-2 truncate font-mono text-[10.5px] text-zinc-400">
                  {preview.path}
                  {preview.truncated ? ` · ${t("truncated")}` : ""}
                </p>
                <pre className="muse-scrollbar max-h-[46vh] overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5">
                  {preview.content}
                </pre>
              </>
            ) : (
              <p className="text-zinc-400">{t("Loading preview…")}</p>
            )
          ) : (
            <div className="flex h-full min-h-[190px] items-center justify-center text-center text-[12px] text-zinc-500">
              {t("Select a file to preview its contents.")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function LibraryView({ filter = "all" }: { filter?: LibraryFilter }) {
  const { t } = useI18n();
  const [artifacts, setArtifacts] = useState<ArtifactDto[]>([]);
  const [kindFilter, setKindFilter] = useState<"" | ArtifactKind>("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<ArtifactDto | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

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

  const handleDelete = async (artifact: ArtifactDto) => {
    if (busyId) return;
    setBusyId(artifact.id);
    setNotice(null);
    try {
      await api.deleteArtifact(artifact.id);
      setArtifacts((current) => current.filter((item) => item.id !== artifact.id));
      if (preview?.id === artifact.id) setPreview(null);
      setNotice({ kind: "ok", text: t("Deleted {title}.", { title: artifact.title }) });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusyId(null);
    }
  };

  const title = t(FILTER_TITLES[filter]);

  return (
    <div data-testid="library-view" className="relative min-h-full">
      <div className="mx-auto w-full max-w-5xl px-5 pb-24 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-[#111827] dark:text-zinc-50">
              {title}
            </h1>
            <p className="mt-1 text-[12.5px] text-[#6B7280] dark:text-zinc-400">
              {t("Artifacts published by Runs live in the persistent Library, surviving workspace resets.")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t("Refresh Artifacts")}
            onClick={() => void load()}
            className="ml-auto h-9 rounded-full border-[#E5E7EB] bg-white px-3.5 text-[12px]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t("Refresh")}
          </Button>
        </div>

        {notice ? (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="library-notice"
            className={cn(
              "mt-4 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px]",
              notice.kind === "ok"
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            {notice.text}
          </p>
        ) : null}

        {filter === "system" ? (
          <SystemFilesBrowser />
        ) : (
          <>
            <div className="mt-5 grid gap-2 sm:grid-cols-[1fr_180px]">
              <label className="relative block">
                <span className="sr-only">{t("Search Artifacts")}</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                <Input
                  data-testid="library-search"
                  aria-label={t("Search Artifacts")}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("Search Artifacts by title or file name…")}
                  className="h-10 rounded-full border-transparent bg-[#F3F4F6] pl-9 text-[13px] dark:bg-white/[0.06]"
                />
              </label>
              <label className="block">
                <span className="sr-only">{t("Filter Artifacts by file type")}</span>
                <select
                  data-testid="library-kind-filter"
                  aria-label={t("Filter Artifacts by file type")}
                  value={kindFilter}
                  onChange={(event) =>
                    setKindFilter(event.target.value as "" | ArtifactKind)
                  }
                  className="flex h-10 w-full rounded-full border-transparent bg-[#F3F4F6] px-3.5 text-[12.5px] text-[#111827] outline-none dark:bg-white/[0.06] dark:text-zinc-100"
                >
                  <option value="">{t("All file types")}</option>
                  {ARTIFACT_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(ARTIFACT_KIND_LABELS[kind])}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <section
              aria-label={t("Artifacts")}
              data-testid="library-artifact-list"
              className="mt-5"
            >
              {loading ? (
                <p className="text-xs text-[#9CA3AF]">{t("Loading Library…")}</p>
              ) : visible.length === 0 ? (
                <div
                  data-testid="library-empty"
                  className="rounded-2xl bg-[#F3F4F6] px-4 py-10 text-center text-[12.5px] text-[#9CA3AF] dark:bg-white/[0.05]"
                >
                  {t(
                    search.trim() || kindFilter
                      ? "No Artifacts match this filter."
                      : "No Artifacts yet. Ask Muse to build a deliverable and publish it to the Library.",
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visible.map((artifact) => (
                    <ArtifactGridCard
                      key={artifact.id}
                      artifact={artifact}
                      onOpen={() => setPreview(artifact)}
                      onDelete={() => void handleDelete(artifact)}
                      deleting={busyId === artifact.id}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {preview ? (
        <ArtifactPreviewModal artifact={preview} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
}
