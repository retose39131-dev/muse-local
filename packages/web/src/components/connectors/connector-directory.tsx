import { Check, Plug, RefreshCw } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { Input } from "../ui/input";
import { SegmentedControl } from "../ui/segmented-control";
import type {
  ConnectorDirectoryState,
  ConnectorDirectoryTab,
  IntegrationRow,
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
  const { featured, visibleRows, groupedVisible, hiddenCount, nonFeaturedCount } =
    directory;

  const renderAction = (item: IntegrationRow) => (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="px-0"
      onClick={() => onScrollToTarget(item.target)}
    >
      {item.connected ? t("Connected") : t("Connect")}
    </Button>
  );

  return (
    <section data-testid="connector-catalog" className="mt-4 flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input
          data-testid="connector-search"
          variant="search"
          aria-label={t("Search")}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={t("Search")}
          className="h-10"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t("Refresh connectors")}
          disabled={busy}
          onClick={onRefresh}
          className="shrink-0"
        >
          <RefreshCw data-icon="inline-start" />
          {t("Refresh")}
        </Button>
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

      <div>
        <h2 className="mb-2 text-subheadline-medium text-text-secondary">{t("Featured")}</h2>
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
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {featured.map((item) => {
              const Icon = item.icon;
              return (
                <Card
                  key={item.id}
                  data-testid={`connector-featured-${item.id}`}
                  variant="grouped"
                  className="flex flex-col rounded-16 p-3.5"
                >
                  <span className="inline-flex size-10 items-center justify-center rounded-12 bg-fill-primary text-accent shadow-elevation-1">
                    <Icon className="size-[18px]" />
                  </span>
                  <p className="mt-3 text-body-emphasized text-text-primary">{item.name}</p>
                  <p className="mt-1 line-clamp-2 text-footnote leading-5 text-text-secondary">
                    {item.description}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    {renderAction(item)}
                    {item.connected ? (
                      <Badge tone="success">
                        <Check className="size-3" />
                        {t("Connected")}
                      </Badge>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-subheadline-medium text-text-secondary">
            {t("All integrations")}
          </h2>
          {nonFeaturedCount > 1 ? (
            <button
              type="button"
              data-testid="connector-view-all"
              aria-expanded={showAll}
              onClick={onToggleShowAll}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-footnote-medium text-accent transition-colors hover:bg-accent-soft"
            >
              {showAll ? t("Show less") : t("View all")}
              {!showAll && hiddenCount > 0 ? (
                <span className="text-footnote text-text-tertiary">({hiddenCount})</span>
              ) : null}
            </button>
          ) : null}
        </div>
        {visibleRows.length === 0 ? (
          <EmptyState
            icon={Plug}
            title={t("No integrations in this filter.")}
            className="rounded-16 bg-fill-secondary-elevated py-5"
          />
        ) : (
          <div className="flex flex-col gap-3">
            {[...groupedVisible.entries()].map(([category, rows]) => (
              <div key={category} className="flex flex-col gap-1.5">
                {groupedVisible.size > 1 ? (
                  <h3 className="px-1 text-caption-1 font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                    {category}
                  </h3>
                ) : null}
                {rows.map((row) => {
                  const Icon = row.icon;
                  return (
                    <div
                      key={row.id}
                      data-testid="connector-catalog-row"
                      data-connected={row.connected ? "true" : "false"}
                      className="flex items-center gap-3 rounded-12 bg-fill-secondary-elevated px-3 py-2.5"
                    >
                      <span className="inline-flex size-8 items-center justify-center rounded-10 bg-fill-primary text-accent shadow-elevation-1">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-footnote-medium text-text-primary">
                          {row.name}
                        </span>
                        <span className="block truncate text-caption-1 text-text-secondary">
                          {row.description}
                        </span>
                      </span>
                      {renderAction(row)}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
