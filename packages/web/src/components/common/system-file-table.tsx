import { ArrowLeft, Plus, RefreshCw } from "lucide-react";
import type { SystemFileEntryDto } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { SystemFileRow } from "./system-file-row";
import { IconButton } from "../ui/icon-button";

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
          <p className="px-6 py-10 text-footnote text-text-secondary">
            {t("Loading…")}
          </p>
        ) : entries.length === 0 ? (
          <p className="px-6 py-16 text-center text-footnote text-text-secondary">
            {t("This folder is empty.")}
          </p>
        ) : (
          <table className="w-full table-fixed border-collapse text-left">
            <thead>
              <tr className="text-subheadline-medium text-text-primary">
                <th scope="col" className="py-2.5 pl-4 pr-3 font-semibold">
                  {t("Name")}
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  {t("Type")}
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  {t("Last modified")}
                </th>
                <th scope="col" className="py-2.5 pl-3 pr-4 text-right font-semibold">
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
