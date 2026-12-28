import { Trash2 } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { EmptyState } from "../../ui/empty-state";
import { Input } from "../../ui/input";
import { Spinner } from "../../ui/spinner";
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
  return (
    <PermissionDetailPage
      title={t("Direct network protocol")}
      notice={data.notice}
      onBack={callbacks.onBack}
    >
      <Card
        variant="glass"
        data-testid="permissions-detail-direct-network"
        className="flex flex-col gap-2 p-2"
      >
        <PermissionDetailSection
          label={t("Passthrough exceptions")}
          testId="permissions-detail-direct-network-controls"
        >
          <form
            className="flex gap-2 p-2"
            onSubmit={(event) => {
              event.preventDefault();
              callbacks.onAddDomain();
            }}
          >
            <Input
              ref={data.domainInputRef}
              data-testid="passthrough-domain-input"
              value={data.domainDraft}
              onChange={(event) =>
                callbacks.onDomainDraftChange(event.target.value)
              }
              placeholder="example.com"
              aria-label={t("Direct network domain")}
              className="h-9 min-w-0 flex-1 font-mono text-[12px]"
            />
            <Button
              type="submit"
              size="sm"
              aria-label={t("Add")}
              data-testid="passthrough-domain-add"
              disabled={data.busy || !data.domainDraft.trim()}
            >
              {data.busy ? <Spinner size="sm" /> : t("Add")}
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
                  className="flex min-h-[46px] items-center gap-2 px-3 py-2"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-text-primary">
                    {domain.domain}
                  </span>
                  {domain.description ? (
                    <span className="hidden max-w-[45%] truncate text-footnote text-text-secondary sm:block">
                      {domain.description}
                    </span>
                  ) : null}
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
      </Card>
    </PermissionDetailPage>
  );
}
