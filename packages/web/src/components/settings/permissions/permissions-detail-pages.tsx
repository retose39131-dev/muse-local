import type { PermissionDetailId } from "./permissions-view-model";
import { ConnectorsDetail } from "./permissions-connectors-detail";
import { DirectNetworkDetail } from "./permissions-direct-network-detail";
import { RoutinesDetail } from "./permissions-routines-detail";
import { SpacesDetail } from "./permissions-spaces-detail";
import type {
  PermissionsDetailCallbacks,
  PermissionsDetailData,
} from "./permissions-detail-types";
import { WebsitesDetail } from "./permissions-websites-detail";

export type { PermissionsDetailCallbacks, PermissionsDetailData };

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
