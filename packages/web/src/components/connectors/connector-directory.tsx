import { ChevronRight, Plug, RefreshCw, Search } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { EmptyState } from "../ui/empty-state";
import { IconButton } from "../ui/icon-button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../ui/input-group";
import { SegmentedControl } from "../ui/segmented-control";
import type {
  ConnectorDirectoryState,
  ConnectorDirectoryTab,
} from "./connector-view-model";

export function ConnectorDirectory({
  search,
  onSearchChange,
  tab,
  onTabChange,
  showAll,
  onToggleShowAll,
  busy,
  onRefresh,
  directory,
  onScrollToTarget,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  tab: ConnectorDirectoryTab;
  onTabChange: (tab: ConnectorDirectoryTab) => void;
  showAll: boolean;
  onToggleShowAll: () => void;
  busy: boolean;
  onRefresh: () => void;
  directory: ConnectorDirectoryState;
  onScrollToTarget: (target: string) => void;
}) {
  const { t } = useI18n();
  const { featured, visibleRows, groupedVisible, nonFeaturedCount } = directory;
  const groupedEntries = [...groupedVisible.entries()];
  const emptyCategoryLabel = groupedEntries[0]?.[0] ?? t("Productivity");

  const viewAllAction =
    nonFeaturedCount > 1 ? (
      <button
        type="button"
        data-testid="connector-view-all"
        aria-expanded={showAll}
        onClick={onToggleShowAll}
        className="inline-flex items-center gap-0.5 text-subheadline-medium text-text-primary transition-colors hover:text-accent"
      >
        <span>{showAll ? t("Show less") : t("View all")}</span>
        <ChevronRight
          aria-hidden="true"
          className={cn(
            "size-4 text-text-secondary transition-transform duration-150",
            showAll && "rotate-90",
          )}
        />
      </button>
    ) : undefined;

  return (
    <section data-testid="connector-catalog" className="flex flex-col gap-4">
      <div>
        <InputGroup variant="search">
          <InputGroupAddon align="start">
            <Search aria-hidden="true" className="size-4" />
          </InputGroupAddon>
          <InputGroupInput
            data-testid="connector-search"
            aria-label={t("Search")}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t("Search")}
            inputSize="lg"
            className="pl-2"
          />
        </InputGroup>
      </div>

      <SegmentedControl
        ariaLabel={t("Connectors")}
        value={tab}
        onChange={onTabChange}
        options={[
          {
            id: "available",
            label: t("Available"),
            testId: "connectors-tab-available",
          },
          {
            id: "connected",
            label: t("Connected"),
            testId: "connectors-tab-connected",
          },
        ]}
      />

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-subheadline-emphasized text-text-secondary">
            {t("Featured")}
          </h2>
          <IconButton
            icon={RefreshCw}
            size={28}
            variant="plain"
            label={t("Refresh connectors")}
            testId="connector-refresh"
            disabled={busy}
            onClick={onRefresh}
          />
        </div>
        {featured.length === 0 ? (
          <EmptyState
            icon={Plug}
            title={t(
              tab === "connected"
                ? "No connected integrations match."
                : "No available integrations match.",
            )}
            className="rounded-16 bg-fill-secondary-elevated py-6"
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {featured.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`connector-featured-${item.id}`}
                  onClick={() => onScrollToTarget(item.target)}
                  className="flex flex-col items-start rounded-16 bg-fill-secondary-elevated p-4 text-left transition-colors duration-150 hover:bg-fill-secondary-elevated-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span
                    className={cn(
                      "inline-flex size-11 items-center justify-center rounded-12",
                      item.iconTone,
                    )}
                  >
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  <span className="mt-3 block text-body-emphasized text-text-primary">
                    {item.name}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-footnote text-text-secondary">
                    {item.description}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {visibleRows.length === 0 ? (
        <SettingsGroup label={emptyCategoryLabel} action={viewAllAction}>
          <EmptyState
            icon={Plug}
            title={t("No integrations in this filter.")}
            className="py-5"
          />
        </SettingsGroup>
      ) : (
        groupedEntries.map(([groupLabel, rows], index) => (
          <SettingsGroup
            key={groupLabel}
            label={groupLabel}
            action={index === 0 ? viewAllAction : undefined}
            divided
          >
            {rows.map((row) => {
              const Icon = row.icon;
              return (
                <div
                  key={row.id}
                  data-testid="connector-catalog-row"
                  data-connected={row.connected ? "true" : "false"}
                >
                  <SettingRow
                    testId={`connector-catalog-open-${row.id}`}
                    icon={
                      <span
                        className={cn(
                          "inline-flex size-8 items-center justify-center rounded-10",
                          row.iconTone,
                        )}
                      >
                        <Icon aria-hidden="true" className="size-4" />
                      </span>
                    }
                    label={row.name}
                    control={
                      <span className="text-subheadline-medium text-accent">
                        {row.connected ? t("Connected") : t("Connect")}
                      </span>
                    }
                    disclosure="chevron"
                    onClick={() => onScrollToTarget(row.target)}
                  />
                </div>
              );
            })}
          </SettingsGroup>
        ))
      )}
    </section>
  );
}
