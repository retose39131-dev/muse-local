import type { ReactNode } from "react";
import {
  AlertCircle,
  Code2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Trash2,
  X,
} from "lucide-react";
import type { ArtifactDto, ArtifactKind } from "@muse/shared";
import { useArtifactPreview } from "../hooks/use-artifact-preview";
import { useI18n, localeCode } from "../lib/i18n";
import { triggerDownload } from "../lib/download";
import { artifactContentUrl } from "../lib/urls";
import { cn } from "../lib/utils";
import { useContextMenu } from "../hooks/use-context-menu";
import { Button } from "./ui/button";
import { FloatingMenu } from "./ui/floating-menu";
import { ModalDialog } from "./ui/modal-dialog";

export const ARTIFACT_KIND_LABELS: Record<ArtifactKind, string> = {
  markdown: "Markdown",
  image: "Image",
  pdf: "PDF",
  csv: "CSV",
  code: "Code",
  other: "File",
};

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(localeCode(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function iconForKind(kind: ArtifactKind) {
  switch (kind) {
    case "image":
      return ImageIcon;
    case "csv":
      return FileSpreadsheet;
    case "code":
      return Code2;
    default:
      return FileText;
  }
}

export function ArtifactCard({
  artifact,
  onOpen,
  onDelete,
  deleting = false,
  testId = "artifact-card",
}: {
  artifact: ArtifactDto;
  onOpen: () => void;
  onDelete?: () => void;
  deleting?: boolean;
  testId?: string;
}) {
  const { t } = useI18n();
  const Icon = iconForKind(artifact.kind);
  const isImage = artifact.kind === "image";
  const menu = useContextMenu();
  return (
    <article
      data-testid={testId}
      data-artifact-id={artifact.id}
      data-kind={artifact.kind}
      data-mime={artifact.mimeType}
      onContextMenu={(event) => menu.openAt(event)}
      className={cn(
        "relative min-w-0 rounded-2xl border border-border bg-background/90 p-2.5 shadow-sm backdrop-blur transition-all duration-150 hover:border-zinc-300 hover:bg-background dark:hover:border-white/20",
        isImage
          ? "flex w-[268px] max-w-full flex-col items-stretch gap-2"
          : "flex items-center gap-2",
      )}
    >
      {isImage ? (
        <button
          type="button"
          data-testid={`${testId}-thumbnail`}
          onClick={onOpen}
          className="block w-full overflow-hidden rounded-xl border border-border bg-muted"
        >
          <img
            src={artifactContentUrl(artifact.id)}
            alt={artifact.title}
            className="h-40 w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
          />
        </button>
      ) : null}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          data-testid={`${testId}-open`}
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50"
        >
          {!isImage ? (
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300">
              <Icon className="size-4" />
            </span>
          ) : null}
          <span className="min-w-0 flex-1">
            <span
              data-testid={`${testId}-title`}
              className="block truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100"
            >
              {artifact.title}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-zinc-400 dark:text-zinc-500">
              <span>{t(ARTIFACT_KIND_LABELS[artifact.kind])}</span>
              <span>{formatBytes(artifact.size)}</span>
              {artifact.threadId ? (
                <span className="truncate font-mono">
                  {t("Thread")} {artifact.threadId}
                </span>
              ) : null}
              {artifact.runId ? (
                <span className="font-mono">{t("Run")} {artifact.runId.slice(0, 8)}</span>
              ) : null}
              <span>{formatTimestamp(artifact.createdAt)}</span>
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <a
            data-testid={`${testId}-download`}
            href={artifactContentUrl(artifact.id, true)}
            download={artifact.fileName}
            aria-label={`${t("Download")} ${artifact.title}`}
            title={t("Download")}
            className="inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-colors duration-150 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Download className="size-3.5" />
          </a>
          {onDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid={`${testId}-delete`}
              aria-label={`${t("Delete")} ${artifact.title}`}
              title={t("Delete Artifact")}
              disabled={deleting}
              onClick={onDelete}
              className="size-8 text-zinc-500 hover:text-red-600 dark:hover:text-red-400"
            >
              <Trash2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>
      <FloatingMenu
        position={menu.menu?.position ?? null}
        onClose={menu.close}
        items={[
          { id: "preview", label: t("预览"), icon: Eye, testId: "artifact-menu-preview" },
          {
            id: "download",
            label: t("下载"),
            icon: Download,
            testId: "artifact-menu-download",
          },
          ...(onDelete
            ? [
                {
                  id: "delete",
                  label: t("删除"),
                  icon: Trash2,
                  danger: true,
                  testId: "artifact-menu-delete",
                },
              ]
            : []),
        ]}
        onSelect={(id) => {
          menu.close();
          if (id === "preview") onOpen();
          else if (id === "download") {
            triggerDownload(artifactContentUrl(artifact.id, true), artifact.fileName);
          } else if (id === "delete") onDelete?.();
        }}
      />
    </article>
  );
}

function parseInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let cursor = 0;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) {
      nodes.push(text.slice(cursor, match.index));
    }
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-${index}`}
          className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[0.9em] text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(
        <strong key={`${keyPrefix}-${index}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      );
    }
    cursor = match.index + token.length;
    index += 1;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function MarkdownPreview({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  while (cursor < lines.length) {
    const line = lines[cursor] ?? "";
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      cursor += 1;
      while (cursor < lines.length && !(lines[cursor] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[cursor] ?? "");
        cursor += 1;
      }
      cursor += 1;
      blocks.push(
        <pre
          key={`code-${key++}`}
          className="muse-scrollbar overflow-auto rounded-xl border border-zinc-100 bg-zinc-50 p-3 font-mono text-[12px] leading-5 text-zinc-700 dark:border-white/[0.06] dark:bg-black/25 dark:text-zinc-200"
        >
          {codeLines.join("\n")}
        </pre>,
      );
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1]?.length ?? 1;
      const content = heading[2] ?? "";
      const className =
        level === 1
          ? "text-[22px] font-semibold tracking-[-0.03em]"
          : level === 2
            ? "text-[18px] font-semibold tracking-[-0.02em]"
            : "text-[15px] font-semibold";
      blocks.push(
        <p key={`h-${key++}`} className={cn("text-zinc-950 dark:text-white", className)}>
          {parseInline(content, `h-${key}`)}
        </p>,
      );
      cursor += 1;
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (cursor < lines.length && /^\s*[-*]\s+/.test(lines[cursor] ?? "")) {
        items.push((lines[cursor] ?? "").replace(/^\s*[-*]\s+/, ""));
        cursor += 1;
      }
      blocks.push(
        <ul key={`ul-${key++}`} className="flex list-disc flex-col gap-1 pl-5 text-[13.5px] leading-6">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{parseInline(item, `li-${key}-${itemIndex}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (cursor < lines.length && /^\s*\d+\.\s+/.test(lines[cursor] ?? "")) {
        items.push((lines[cursor] ?? "").replace(/^\s*\d+\.\s+/, ""));
        cursor += 1;
      }
      blocks.push(
        <ol key={`ol-${key++}`} className="flex list-decimal flex-col gap-1 pl-5 text-[13.5px] leading-6">
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{parseInline(item, `oli-${key}-${itemIndex}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    if (line.trim() === "") {
      cursor += 1;
      continue;
    }
    const paragraph: string[] = [line];
    cursor += 1;
    while (
      cursor < lines.length &&
      (lines[cursor] ?? "").trim() !== "" &&
      !/^(#{1,6})\s+/.test(lines[cursor] ?? "") &&
      !/^\s*[-*]\s+/.test(lines[cursor] ?? "") &&
      !/^\s*\d+\.\s+/.test(lines[cursor] ?? "") &&
      !(lines[cursor] ?? "").trim().startsWith("```")
    ) {
      paragraph.push(lines[cursor] ?? "");
      cursor += 1;
    }
    blocks.push(
      <p key={`p-${key++}`} className="whitespace-pre-wrap text-[13.5px] leading-6">
        {parseInline(paragraph.join("\n"), `p-${key}`)}
      </p>,
    );
  }
  return <div className="flex flex-col gap-2.5 text-zinc-700 dark:text-zinc-200">{blocks}</div>;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const source = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? "";
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entries) => entries.some((entry) => entry.length > 0));
}

function CsvPreview({ text }: { text: string }) {
  const { t } = useI18n();
  const rows = parseCsvRows(text);
  if (rows.length === 0) {
    return <p className="text-xs text-zinc-400">{t("This CSV file has no rows.")}</p>;
  }
  const [header, ...body] = rows;
  return (
    <div className="muse-scrollbar max-h-[60vh] overflow-auto rounded-xl border border-zinc-200 dark:border-white/10">
      <table data-testid="artifact-preview-csv-table" className="w-full border-collapse text-left text-[12px]">
        <thead className="bg-zinc-50 dark:bg-white/[0.04]">
          <tr>
            {(header ?? []).map((cell, cellIndex) => (
              <th
                key={cellIndex}
                scope="col"
                className="whitespace-nowrap border-b border-zinc-200 px-3 py-2 font-semibold text-zinc-600 dark:border-white/10 dark:text-zinc-300"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {(header ?? []).map((_, cellIndex) => (
                <td key={cellIndex} className="px-3 py-1.5 text-zinc-700 dark:text-zinc-200">
                  {row[cellIndex] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PreviewBody({
  artifact,
  text,
  loading,
  error,
}: {
  artifact: ArtifactDto;
  text: string | null;
  loading: boolean;
  error: string | null;
}) {
  const { t } = useI18n();
  if (artifact.kind === "image") {
    return (
      <img
        data-testid="artifact-preview-image"
        src={artifactContentUrl(artifact.id)}
        alt={artifact.title}
        className="mx-auto max-h-[65vh] max-w-full rounded-xl object-contain"
      />
    );
  }
  if (artifact.kind === "pdf") {
    return (
      <iframe
        data-testid="artifact-preview-pdf"
        src={artifactContentUrl(artifact.id)}
        title={artifact.title}
        className="h-[65vh] w-full rounded-xl border border-zinc-200 dark:border-white/10"
      />
    );
  }
  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-zinc-400">
        <span className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-violet-500" />
        {t("Loading preview…")}
      </div>
    );
  }
  if (error) {
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
      >
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
        {error}
      </p>
    );
  }
  if (artifact.kind === "markdown") {
    return (
      <div
        data-testid="artifact-preview-markdown"
        className="muse-scrollbar max-h-[65vh] overflow-auto rounded-xl border border-zinc-100 bg-white/80 p-4 dark:border-white/[0.06] dark:bg-black/20"
      >
        <MarkdownPreview text={text ?? ""} />
      </div>
    );
  }
  if (artifact.kind === "csv") {
    return <CsvPreview text={text ?? ""} />;
  }
  if (artifact.kind === "code") {
    return (
      <pre
        data-testid="artifact-preview-code"
        className="muse-scrollbar max-h-[65vh] overflow-auto rounded-xl border border-zinc-100 bg-zinc-50 p-4 font-mono text-[12px] leading-5 text-zinc-700 dark:border-white/[0.06] dark:bg-black/25 dark:text-zinc-200"
      >
        <code>{text ?? ""}</code>
      </pre>
    );
  }
  return (
    <p className="py-8 text-center text-sm text-zinc-400">
      {t("Preview is not available for this file type. Use download to open it locally.")}
    </p>
  );
}

export function ArtifactPreviewModal({
  artifact,
  onClose,
}: {
  artifact: ArtifactDto;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { text, loading, error } = useArtifactPreview(artifact);

  return (
    <ModalDialog
      title={`${artifact.title} ${t("preview")}`}
      onClose={onClose}
      testId="artifact-preview-modal"
      overlayClassName="z-50 bg-zinc-950/45 p-4 backdrop-blur-sm sm:p-4"
      panelClassName="flex max-h-[88vh] max-w-3xl flex-col overflow-hidden rounded-3xl border-zinc-200/80 shadow-2xl dark:bg-zinc-950"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-zinc-100 px-5 py-3.5 dark:border-white/[0.08]">
        <span className="min-w-0 flex-1">
          <span
            data-testid="artifact-preview-title"
            className="block truncate text-[15px] font-semibold text-zinc-950 dark:text-white"
          >
            {artifact.title}
          </span>
          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
            {t(ARTIFACT_KIND_LABELS[artifact.kind])} · {formatBytes(artifact.size)} ·{" "}
            {artifact.fileName}
          </span>
        </span>
        <a
          data-testid="artifact-preview-download"
          href={artifactContentUrl(artifact.id, true)}
          download={artifact.fileName}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
        >
          <Download className="size-3.5" />
          {t("Download")}
        </a>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="artifact-preview-close"
          aria-label={t("Close Artifact preview")}
          onClick={onClose}
          className="size-8"
        >
          <X className="size-4" />
        </Button>
      </header>
      <div className="muse-scrollbar min-h-0 flex-1 overflow-auto p-5">
        <PreviewBody
          artifact={artifact}
          text={text}
          loading={loading}
          error={error}
        />
      </div>
    </ModalDialog>
  );
}
