import type { RefObject } from "react";
import type {
  PassthroughDomainDto,
  PermissionOverviewItem,
} from "@muse/shared";
import type { SettingsTab } from "../settings-modal";
import type {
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
