import { Settings } from "lucide-react";
import { Skeleton } from "../ui/skeleton";

export interface EmailInboxItem {
  id: string;
  sender: string;
  subject: string;
  preview: string;
  time: string;
}

export interface EmailInboxPanelProps {
  title: string;
  settingsLabel: string;
  loading?: boolean;
  items?: EmailInboxItem[];
  emptyTitle?: string;
  onOpenSettings?: () => void;
}

export function EmailInboxPanel({
  title,
  settingsLabel,
  loading = false,
  items = [],
  emptyTitle,
  onOpenSettings,
}: EmailInboxPanelProps) {
  return (
    <section data-testid="email-inbox-panel">
      <div className="flex items-center gap-2">
        <h3 className="text-title-3-medium text-text-primary">{title}</h3>
        <button
          type="button"
          data-testid="drawer-email-settings"
          aria-label={settingsLabel}
          title={settingsLabel}
          onClick={onOpenSettings}
          className="ml-auto inline-flex size-8 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
        >
          <Settings className="size-[18px]" />
        </button>
      </div>
      {loading ? (
        <div className="mt-3 flex flex-col gap-4">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex flex-col gap-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="mt-3 text-footnote text-text-secondary">
          {emptyTitle}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-0.5 rounded-10 p-2 transition-colors duration-150 hover:bg-fill-secondary"
            >
              <span className="flex items-center gap-2 text-footnote-medium text-text-primary">
                <span className="min-w-0 flex-1 truncate">{item.sender}</span>
                <span className="shrink-0 text-caption-1 text-text-secondary">
                  {item.time}
                </span>
              </span>
              <span className="truncate text-footnote text-text-primary">
                {item.subject}
              </span>
              <span className="line-clamp-2 text-caption-1 leading-4 text-text-secondary">
                {item.preview}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
