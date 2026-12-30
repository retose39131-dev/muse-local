import { Trash2 } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { cn } from "../../../lib/utils";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { Input } from "../../ui/input";
import { Spinner } from "../../ui/spinner";
import { Switch } from "../../ui/switch";
import {
  DetailRows,
  PermissionDetailPage,
  PermissionDetailSection,
} from "./permissions-detail-page";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "./permissions-detail-types";

export function DirectNetworkDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  const adding = data.addingDomain ?? false;
  return (
    <PermissionDetailPage
      title={t("Direct network protocol")}
      notice={data.notice}
      onBack={callbacks.onBack}
    >
      <div
        data-testid="permissions-detail-direct-network"
        className="flex flex-col gap-2"
      >
        <PermissionDetailSection
          label={t("Passthrough exceptions")}
          testId="permissions-detail-direct-network-controls"
        >
          <form
            className="flex flex-col gap-2 p-2 sm:flex-row sm:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              callbacks.onAddDomain();
            }}
          >
            <Input
              ref={data.domainInputRef}
              data-testid="passthrough-domain-input"
              value={data.domainDraft}
              disabled={data.busy}
              onChange={(event) =>
                callbacks.onDomainDraftChange(event.target.value)
              }
              placeholder="example.com"
              aria-label={t("Direct network domain")}
              className="h-9 min-w-0 flex-1 font-mono text-footnote"
            />
            <Input
              data-testid="passthrough-domain-description"
              value={data.domainDescriptionDraft ?? ""}
              disabled={data.busy}
              onChange={(event) =>
                callbacks.onDomainDescriptionDraftChange?.(event.target.value)
              }
              placeholder={t("Optional description")}
              aria-label={t("Direct network description")}
              className="h-9 min-w-0 flex-1 text-footnote"
            />
            <Button
              type="submit"
              size="sm"
              aria-label={t("Add")}
              aria-busy={adding}
              data-testid="passthrough-domain-add"
              disabled={data.busy || !data.domainDraft.trim()}
            >
              {adding ? <Spinner data-icon="inline-start" /> : null}
              {t("Add")}
            </Button>
          </form>
          {data.domains.length === 0 ? (
            <EmptyState
              testId="permissions-empty-direct_network"
              title={t("No direct network domains yet")}
              className="py-6"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="permissions-empty-action-direct_network"
                  onClick={() => data.domainInputRef.current?.focus()}
                >
                  {t("Add direct network domain")}
                </Button>
              }
            />
          ) : (
            <DetailRows>
              {data.domains.map((domain) => (
                <div
                  key={domain.id}
                  data-testid="passthrough-domain-row"
                  data-domain-id={domain.id}
                  data-enabled={domain.enabled ? "true" : "false"}
                  className="flex min-h-14 items-center gap-3 px-3 py-2"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "truncate font-mono text-subheadline",
                          domain.enabled
                            ? "text-text-primary"
                            : "text-text-secondary",
                        )}
                      >
                        {domain.domain}
                      </span>
                      {!domain.enabled ? (
                        <Badge
                          tone="neutral"
                          size="sm"
                          data-testid="passthrough-domain-status"
                        >
                          {t("Paused")}
                        </Badge>
                      ) : null}
                    </div>
                    {domain.description ? (
                      <span className="truncate text-footnote text-text-secondary">
                        {domain.description}
                      </span>
                    ) : null}
                  </div>
                  <Switch
                    checked={domain.enabled}
                    disabled={data.busy}
                    size="sm"
                    testId="passthrough-domain-toggle"
                    ariaLabel={t(
                      domain.enabled
                        ? "Disable passthrough for {domain}"
                        : "Enable passthrough for {domain}",
                      { domain: domain.domain },
                    )}
                    onCheckedChange={(enabled) =>
                      callbacks.onToggleDomain?.(domain, enabled)
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    data-testid="passthrough-domain-delete"
                    aria-label={t("Delete")}
                    disabled={data.busy}
                    onClick={() => callbacks.onDeleteDomain(domain.id)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </DetailRows>
          )}
        </PermissionDetailSection>
      </div>
    </PermissionDetailPage>
  );
}
