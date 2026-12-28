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
      <div className="flex flex-wrap items-center gap-3 px-6 pb-4 pt-10 sm:px-8">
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
        <div className="ml-auto flex items-center gap-1.5">
          {onCreate ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="system-files-create"
              onClick={onCreate}
            >
              <Plus data-icon="inline-start" />
              {t("New file")}
            </Button>
          ) : null}
          <IconButton
            icon={RefreshCw}
            label={t("Refresh")}
            size={36}
            variant="plain"
            testId="system-files-refresh"
            onClick={onRefresh}
          />
        </div>
      </div>

      {error ? (
        <AlertBanner tone="warning" className="mx-6 mb-2 sm:mx-8">
          {error}
        </AlertBanner>
      ) : null}

      <div className="w-full flex-1 px-4 pb-20 pt-1 sm:px-8">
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
              <tr className="border-b border-fill-divider text-subheadline text-text-secondary">
                <th scope="col" className="pl-4 pr-3 py-2 font-normal">
                  {t("Name")}
                </th>
                <th scope="col" className="px-3 py-2 font-normal">
                  {t("Type")}
                </th>
                <th scope="col" className="px-3 py-2 font-normal">
                  {t("Last modified")}
                </th>
                <th scope="col" className="pl-3 pr-4 py-2 text-right font-normal">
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
