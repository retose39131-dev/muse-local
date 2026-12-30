import type { PermissionPresetValue } from "@muse/shared";
import { useConnectorPermissionDetail } from "../../../hooks/use-connector-permission-detail";
import { PermissionsConnectorItemDetail } from "./permissions-connector-item-detail";
import type { ConnectorPermissionTarget } from "./permissions-view-model";

export function PermissionsConnectorDrilldown({
  target,
  connectorDefault,
  onMutated,
  onBack,
  onManageConnectors,
}: {
  target: ConnectorPermissionTarget;
  connectorDefault: PermissionPresetValue;
  onMutated: () => Promise<void> | void;
  onBack: () => void;
  onManageConnectors: () => void;
}) {
  const controller = useConnectorPermissionDetail({ target, onMutated });
  return (
    <PermissionsConnectorItemDetail
      target={target}
      connectorDefault={connectorDefault}
      loading={controller.loading}
      loadError={controller.loadError}
      mcpServer={controller.mcpServer}
      googlePerms={controller.googlePerms}
      search={controller.search}
      onSearchChange={controller.setSearch}
      busyKey={controller.busyKey}
      notice={controller.notice}
      onBack={onBack}
      onRetry={() => void controller.reload()}
      onManageConnectors={onManageConnectors}
      onUpdateMcpTool={(toolId, effect) =>
        void controller.updateMcpTool(toolId, effect)
      }
      onUpdateAllMcpTools={(effect) => void controller.updateAllMcpTools(effect)}
      onUpdateGoogleAccess={(access, effect) =>
        void controller.updateGoogleAccess(access, effect)
      }
    />
  );
}
