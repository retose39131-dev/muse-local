import { ArrowLeft, FolderOpen, Plus, RefreshCw } from "lucide-react";
import type { SystemFileEntryDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { IconButton } from "../ui/icon-button";
import { Skeleton } from "../ui/skeleton";
import { SystemFileRow } from "./system-file-row";

interface SystemFileTableProps {
  entries: SystemFileEntryDto[];
  folderPath: string;
  loading: boolean;
  error: string | null;
  now?: Date;
  onOpen: (entry: SystemFileEntryDto) => void;
  onContextMenu: (event: React.MouseEvent, entry: SystemFileEntryDto) => void;
  onUp: () => void;
  onRefresh: () => void;
  onCreate?: () => void;
}

export function SystemFileTable({
  entries,
  folderPath,
  loading,
  error,
  now,
  onOpen,
  onContextMenu,
  onUp,
  onRefresh,
  onCreate,
}: SystemFileTableProps) {
  const { t } = useI18n();
  return (
    <div data-testid="system-files-browser" className="flex min-h-full w-full flex-col">
      <div className="flex flex-wrap items-center gap-3 px-8 pb-5 pt-[42px] lg:px-16">
        {folderPath !== "." ? (
          <IconButton
            icon={ArrowLeft}
            label={t("Up one level")}
            size={36}
            variant="filled"
            testId="system-files-up"
            onClick={onUp}
          />
        ) : null}
        <h1 className="text-page-title text-text-primary">{t("System files")}</h1>
        {folderPath !== "." ? (
          <span className="rounded-full bg-fill-secondary px-2.5 py-1 font-mono text-caption-1 text-text-secondary">
            /{folderPath}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {onCreate ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="system-files-create"
              aria-label={t("New file")}
              title={t("New file")}
              onClick={onCreate}
            >
              <Plus />
            </Button>
          ) : null}
          <IconButton
            icon={RefreshCw}
            label={t("Refresh")}
            size={28}
            variant="plain"
            testId="system-files-refresh"
            onClick={onRefresh}
          />
        </div>
      </div>

      {error ? (
        <AlertBanner tone="warning" className="mx-8 mb-2 lg:mx-16">
          {error}
        </AlertBanner>
      ) : null}

      <div className="w-full flex-1 px-4 pb-20 pt-1 lg:px-12">
        {loading ? (
          <div
            data-testid="system-files-loading"
            role="status"
            aria-label={t("Loading…")}
            className="flex flex-col gap-1 px-4 py-3"
          >
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="flex min-h-12 items-center gap-3 border-b border-fill-divider py-2.5"
              >
                <Skeleton className="size-8 shrink-0 rounded-8" />
                <Skeleton className="h-4 w-44 rounded-8" />
                <Skeleton className="ml-auto h-3.5 w-14 rounded-8" />
                <Skeleton className="h-3.5 w-20 rounded-8" />
                <Skeleton className="h-3.5 w-12 rounded-8" />
              </div>
            ))}
          </div>
        ) : entries.length === 0 ? (
          <EmptyState
            icon={FolderOpen}
            title={t("This folder is empty.")}
            testId="system-files-empty"
            className="py-16"
          />
        ) : (
          <table className="w-full table-fixed border-separate border-spacing-0 text-left">
            <thead>
              <tr className="text-subheadline-medium text-text-secondary">
                <th
                  scope="col"
                  className="border-b border-fill-divider py-2.5 pl-4 pr-3 text-subheadline-medium text-text-secondary"
                >
                  {t("Name")}
                </th>
                <th
                  scope="col"
                  className="border-b border-fill-divider px-3 py-2.5 text-subheadline-medium text-text-secondary"
                >
                  {t("Type")}
                </th>
                <th
                  scope="col"
                  className="border-b border-fill-divider px-3 py-2.5 text-subheadline-medium text-text-secondary"
                >
                  {t("Last modified")}
                </th>
                <th
                  scope="col"
                  className="border-b border-fill-divider py-2.5 pl-3 pr-4 text-right text-subheadline-medium text-text-secondary"
                >
                  {t("Size")}
                </th>
              </tr>
            </thead>
            <colgroup>
              <col className="w-[52%]" />
              <col className="w-[14%]" />
              <col className="w-[18%]" />
              <col className="w-[16%]" />
            </colgroup>
            <tbody>
              {entries.map((entry) => (
                <SystemFileRow
                  key={entry.path}
                  entry={entry}
                  now={now}
                  onOpen={onOpen}
                  onContextMenu={onContextMenu}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
