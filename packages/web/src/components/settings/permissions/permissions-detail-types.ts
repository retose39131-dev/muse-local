import type { RefObject } from "react";
import type {
  PassthroughDomainDto,
  PermissionOverviewItem,
} from "@muse/shared";
import type { SettingsTab } from "../settings-modal";
import type {
  ConnectorPermissionTarget,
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
  domainDescriptionDraft?: string;
  busy: boolean;
  addingDomain?: boolean;
  notice: PermissionNotice | null;
  domainInputRef: RefObject<HTMLInputElement | null>;
}

export interface PermissionsDetailCallbacks {
  onBack: () => void;
  onOpenTab: (tab: SettingsTab) => void;
  onOpenLibrary: () => void;
  onOpenSpaceById?: (spaceId: string) => void;
  onEditRoutine?: (routineId: string) => void;
  onSelectConnector?: (target: ConnectorPermissionTarget) => void;
  onOpenPolicyEditor: (
    target: PolicyEditorTarget,
    mode: "edit" | "new",
    policyId?: string,
  ) => void;
  onDomainDraftChange: (value: string) => void;
  onDomainDescriptionDraftChange?: (value: string) => void;
  onAddDomain: () => void;
  onToggleDomain?: (domain: PassthroughDomainDto, enabled: boolean) => void;
  onDeleteDomain: (id: string) => void;
}
