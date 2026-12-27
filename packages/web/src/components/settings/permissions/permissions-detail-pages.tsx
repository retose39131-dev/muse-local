import type { RefObject } from "react";
import { Trash2 } from "lucide-react";
import type {
  PassthroughDomainDto,
  PermissionOverviewItem,
} from "@muse/shared";
import { useI18n } from "../../../lib/i18n";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { Input } from "../../ui/input";
import type { SettingsTab } from "../settings-modal";
import {
  DetailRows,
  PermissionDetailPage,
  PermissionDetailSection,
  PermissionItemRow,
} from "./permissions-detail-page";
import type {
  PermissionDetailId,
  PermissionNotice,
  PolicyEditorTarget,
} from "./permissions-view-model";

export interface PermissionsDetailData {
  connectorItems: PermissionOverviewItem[];
  toolPolicyItems: PermissionOverviewItem[];
  websiteItems: PermissionOverviewItem[];
  spaceItems: PermissionOverviewItem[];
  routineItems: PermissionOverviewItem[];
  domains: PassthroughDomainDto[];
  domainDraft: string;
  busy: boolean;
  notice: PermissionNotice | null;
  domainInputRef: RefObject<HTMLInputElement | null>;
}

export interface PermissionsDetailCallbacks {
  onBack: () => void;
  onOpenTab: (tab: SettingsTab) => void;
  onOpenLibrary: () => void;
  onOpenPolicyEditor: (
    target: PolicyEditorTarget,
    mode: "edit" | "new",
    policyId?: string,
  ) => void;
  onDomainDraftChange: (value: string) => void;
  onAddDomain: () => void;
  onDeleteDomain: (id: string) => void;
}

function ConnectorsDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Connectors")}
      notice={data.notice}
      onBack={callbacks.onBack}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="permissions-manage-connectors"
          onClick={() => callbacks.onOpenTab("connectors")}
        >
          {t("Manage connectors")}
        </Button>
      }
    >
      <PermissionDetailSection
        label={t("Connectors")}
        testId="permissions-detail-connectors"
      >
        {data.connectorItems.length === 0 ? (
          <EmptyState
            testId="permissions-empty-connectors"
            title={t("No connectors configured yet")}
            className="py-6"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="permissions-empty-action-connectors"
                onClick={() => callbacks.onOpenTab("connectors")}
              >
                {t("Manage connectors")}
              </Button>
            }
          />
        ) : (
          <DetailRows>
            {data.connectorItems.map((item) => (
              <PermissionItemRow
                key={item.id}
                item={item}
                actionTestId={`permissions-open-${item.id}`}
                actionLabel={t("Manage")}
                onAction={() => callbacks.onOpenTab("connectors")}
              />
            ))}
          </DetailRows>
        )}
      </PermissionDetailSection>

      <PermissionDetailSection
        label={t("Tool policies")}
        testId="permissions-detail-tool-policies"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="permissions-new-tool-policy"
            onClick={() => callbacks.onOpenPolicyEditor("connectors", "new")}
          >
            {t("New policy")}
          </Button>
        }
      >
        {data.toolPolicyItems.length === 0 ? (
          <EmptyState
            testId="permissions-empty-tool_policies"
            title={t("No tool policies yet. Default policies apply.")}
            className="py-6"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="permissions-empty-action-tool_policies"
                onClick={() => callbacks.onOpenPolicyEditor("connectors", "new")}
              >
                {t("New policy")}
              </Button>
            }
          />
        ) : (
          <DetailRows>
            {data.toolPolicyItems.map((item) => (
              <PermissionItemRow
                key={item.id}
                item={item}
                actionTestId={`permissions-edit-${item.id}`}
                actionLabel={t("Edit")}
                onAction={() =>
                  callbacks.onOpenPolicyEditor(
                    "connectors",
                    "edit",
                    item.referenceId ?? item.id,
                  )
                }
              />
            ))}
          </DetailRows>
        )}
      </PermissionDetailSection>
    </PermissionDetailPage>
  );
}

function WebsitesDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Websites")}
      notice={data.notice}
      onBack={callbacks.onBack}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="permissions-new-website-policy"
          onClick={() => callbacks.onOpenPolicyEditor("websites", "new")}
        >
          {t("New website policy")}
        </Button>
      }
    >
      <PermissionDetailSection
        label={t("Website policies")}
        testId="permissions-detail-websites"
      >
        {data.websiteItems.length === 0 ? (
          <EmptyState
            testId="permissions-empty-websites"
            title={t("No website policies yet")}
            className="py-6"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="permissions-empty-action-websites"
                onClick={() => callbacks.onOpenPolicyEditor("websites", "new")}
              >
                {t("New website policy")}
              </Button>
            }
          />
        ) : (
          <DetailRows>
            {data.websiteItems.map((item) => (
              <PermissionItemRow
                key={item.id}
                item={item}
                actionTestId={`permissions-edit-${item.id}`}
                actionLabel={t("Edit")}
                onAction={() =>
                  callbacks.onOpenPolicyEditor(
                    "websites",
                    "edit",
                    item.referenceId ?? item.id,
                  )
                }
              />
            ))}
          </DetailRows>
        )}
      </PermissionDetailSection>
    </PermissionDetailPage>
  );
}

function SpacesDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Spaces")}
      notice={data.notice}
      onBack={callbacks.onBack}
    >
      <PermissionDetailSection
        label={t("Spaces")}
        testId="permissions-detail-spaces"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="permissions-open-library"
            onClick={callbacks.onOpenLibrary}
          >
            {t("Open Library")}
          </Button>
        }
      >
        {data.spaceItems.length === 0 ? (
          <EmptyState
            testId="permissions-empty-spaces"
            title={t("No space artifacts yet")}
            className="py-6"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="permissions-empty-action-spaces"
                onClick={callbacks.onOpenLibrary}
              >
                {t("Open Library")}
              </Button>
            }
          />
        ) : (
          <DetailRows>
            {data.spaceItems.map((item) => (
              <PermissionItemRow
                key={item.id}
                item={item}
                actionTestId={`permissions-open-${item.id}`}
                actionLabel={t("Open")}
                onAction={callbacks.onOpenLibrary}
              />
            ))}
          </DetailRows>
        )}
      </PermissionDetailSection>
    </PermissionDetailPage>
  );
}

function RoutinesDetail({
  data,
  callbacks,
}: {
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  const { t } = useI18n();
  return (
    <PermissionDetailPage
      title={t("Scheduled tasks")}
      notice={data.notice}
      onBack={callbacks.onBack}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="permissions-manage-routines"
          onClick={() => callbacks.onOpenTab("notifications")}
        >
          {t("Manage routines")}
        </Button>
      }
    >
      <PermissionDetailSection
        label={t("Scheduled tasks")}
        testId="permissions-detail-routines"
      >
        {data.routineItems.length === 0 ? (
          <EmptyState
            testId="permissions-empty-routines"
            title={t("No scheduled tasks yet")}
            className="py-6"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="permissions-empty-action-routines"
                onClick={() => callbacks.onOpenTab("notifications")}
              >
                {t("Manage routines")}
              </Button>
            }
          />
        ) : (
          <DetailRows>
            {data.routineItems.map((item) => (
              <PermissionItemRow
                key={item.id}
                item={item}
                actionTestId={`permissions-open-${item.id}`}
                actionLabel={t("Manage")}
                onAction={() => callbacks.onOpenTab("notifications")}
              />
            ))}
          </DetailRows>
        )}
      </PermissionDetailSection>
    </PermissionDetailPage>
  );
}

function DirectNetworkDetail({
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
      <div
        data-testid="permissions-detail-direct-network"
        className="flex flex-col gap-2"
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
              onChange={(event) => callbacks.onDomainDraftChange(event.target.value)}
              placeholder="example.com"
              aria-label={t("Direct network domain")}
              className="h-9 min-w-0 flex-1 font-mono text-[12px]"
            />
            <Button
              type="submit"
              size="sm"
              data-testid="passthrough-domain-add"
              disabled={data.busy || !data.domainDraft.trim()}
            >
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
                    <Trash2 data-icon="inline-start" />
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

export function PermissionsDetailView({
  detail,
  data,
  callbacks,
}: {
  detail: PermissionDetailId;
  data: PermissionsDetailData;
  callbacks: PermissionsDetailCallbacks;
}) {
  switch (detail) {
    case "connectors":
      return <ConnectorsDetail data={data} callbacks={callbacks} />;
    case "websites":
      return <WebsitesDetail data={data} callbacks={callbacks} />;
    case "spaces":
      return <SpacesDetail data={data} callbacks={callbacks} />;
    case "routines":
      return <RoutinesDetail data={data} callbacks={callbacks} />;
    case "direct_network":
      return <DirectNetworkDetail data={data} callbacks={callbacks} />;
  }
}
