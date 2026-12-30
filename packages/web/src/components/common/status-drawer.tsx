import { Fragment, useEffect, useRef, type ComponentType, type ReactNode } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

export interface StatusDrawerTab {
  id: number;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  testId: string;
  badge?: boolean;
  badgeTestId?: string;
}

export interface StatusDrawerProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  testId?: string;
  dataTab?: number;
  header: ReactNode;
  tabs?: StatusDrawerTab[];
  activeTab?: number;
  onTabChange?: (tab: number) => void;
  closeLabel: string;
  /** Overlay on top of a visible docked browser panel instead of reflowing it. */
  overlay?: boolean;
  children: ReactNode;
}

/**
 * Live Muse 360px right status drawer. Desktop renders it as a flex sibling
 * column that reflows the chat stage instead of overlaying it.
 */
export function StatusDrawer({
  open,
  onClose,
  ariaLabel,
  testId = "assistant-drawer",
  dataTab,
  header,
  tabs,
  activeTab = 0,
  onTabChange,
  closeLabel,
  overlay = false,
  children,
}: StatusDrawerProps) {
  const tabCount = tabs?.length ?? 0;
  const activeIndex = Math.max(
    0,
    tabs?.findIndex((tab) => tab.id === activeTab) ?? 0,
  );
  const requestedTabRef = useRef<number | null>(null);
  useEffect(() => {
    requestedTabRef.current = null;
  }, [activeTab]);
  const handleTabChange = (rawValue: string) => {
    const next = Number(rawValue);
    if (next === activeTab || requestedTabRef.current === next) return;
    requestedTabRef.current = next;
    onTabChange?.(next);
  };
  return (
    <aside
      data-testid={testId}
      data-print-hidden
      data-open={open ? "true" : "false"}
      data-tab={dataTab}
      data-overlay={overlay ? "true" : "false"}
      aria-label={ariaLabel}
      aria-hidden={!open}
      className={cn(
        "muse-drawer flex h-dvh flex-col overflow-hidden border-l border-fill-divider bg-bg-primary text-text-primary",
        overlay
          ? cn(
              "fixed inset-y-0 right-0 z-50 w-[min(360px,94vw)]",
              open
                ? "pointer-events-auto translate-x-0 opacity-100"
                : "pointer-events-none translate-x-full opacity-0",
            )
          : cn(
              "fixed inset-y-0 right-0 z-40 w-[min(360px,94vw)] md:static md:z-auto md:shrink-0",
              open
                ? "pointer-events-auto translate-x-0 opacity-100 md:w-[360px]"
                : "pointer-events-none translate-x-full opacity-0 md:w-0 md:border-l-0",
            ),
      )}
    >
      <div
        data-testid={`${testId}-inner`}
        className="relative flex h-full min-w-0 flex-1 flex-col md:w-[360px] md:min-w-[360px]"
      >
        <button
          type="button"
          data-testid={`${testId}-close`}
          aria-label={closeLabel}
          onClick={onClose}
          className="absolute right-3 top-3 z-10 inline-flex size-9 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-fill-secondary hover:text-text-primary"
        >
          <X className="size-[21px]" />
        </button>

        {header}

        {tabs && tabs.length > 0 ? (
          <TabsPrimitive.Root
            value={String(activeTab)}
            onValueChange={handleTabChange}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsPrimitive.List
              aria-label={ariaLabel}
              onClick={(event) => {
                const target =
                  event.target instanceof Element
                    ? event.target.closest<HTMLElement>("[data-tab-id]")
                    : null;
                if (target?.dataset.tabId !== undefined) {
                  handleTabChange(target.dataset.tabId);
                }
              }}
              className="relative mx-4 flex h-9 shrink-0 items-center rounded-full bg-fill-secondary p-1"
            >
              {tabCount > 0 ? (
                <span
                  aria-hidden="true"
                  data-testid="status-drawer-tab-indicator"
                  className="pointer-events-none absolute left-1 top-1 h-7 rounded-16 bg-fill-primary shadow-elevation-1 transition-transform duration-200 ease-out"
                  style={{
                    width: `calc((100% - 8px) / ${tabCount})`,
                    transform: `translateX(${activeIndex * 100}%)`,
                  }}
                />
              ) : null}
              {tabs.map((tab, index) => {
                const Icon = tab.icon;
                const active = tab.id === activeTab;
                const showDivider =
                  index > 0 && index !== activeIndex && index - 1 !== activeIndex;
                return (
                  <Fragment key={tab.id}>
                    {showDivider ? (
                      <span
                        aria-hidden="true"
                        className="relative z-10 h-3.5 w-px shrink-0 bg-fill-divider"
                      />
                    ) : null}
                    <TabsPrimitive.Trigger
                      value={String(tab.id)}
                      aria-label={tab.label}
                      data-testid={tab.testId}
                      data-tab-id={tab.id}
                      className={cn(
                        "relative z-10 inline-flex h-7 min-w-0 flex-1 items-center justify-center rounded-full transition-colors duration-150",
                        active
                          ? "text-text-primary"
                          : "text-text-secondary hover:text-text-primary",
                      )}
                    >
                      <Icon className="size-[16px]" strokeWidth={1.7} />
                      {tab.badge ? (
                        <span
                          aria-hidden="true"
                          data-testid={tab.badgeTestId}
                          className="sr-only"
                        />
                      ) : null}
                    </TabsPrimitive.Trigger>
                  </Fragment>
                );
              })}
            </TabsPrimitive.List>
            {tabs.map((tab) => (
              <TabsPrimitive.Content
                key={tab.id}
                value={String(tab.id)}
                className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-4 outline-none"
              >
                {children}
              </TabsPrimitive.Content>
            ))}
          </TabsPrimitive.Root>
        ) : (
          <div className="muse-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-4">
            {children}
          </div>
        )}
      </div>
    </aside>
  );
}
