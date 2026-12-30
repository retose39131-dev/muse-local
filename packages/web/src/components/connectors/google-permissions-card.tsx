import type {
  ConnectorAccess,
  ConnectorPermissionsDto,
  ConnectorServiceId,
  PolicyEffect,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { PolicyEffectSelect } from "../common/policy-effect-select";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { FieldLabel } from "../ui/form-field";

export function GooglePermissionsCard({
  permissions,
  busy,
  onPermissionChange,
}: {
  permissions: ConnectorPermissionsDto;
  busy: "credentials" | "disconnect" | "permissions" | null;
  onPermissionChange: (
    service: ConnectorServiceId,
    access: ConnectorAccess,
    effect: PolicyEffect,
  ) => void;
}) {
  const { t } = useI18n();
  const rows: Array<{
    service: ConnectorServiceId;
    access: ConnectorAccess;
    label: string;
    description?: string;
  }> = [
    {
      service: "gmail",
      access: "read",
      label: `${t("Gmail")} ${t("read")}`,
      description: t(
        "List, search and read messages; create drafts, send, archive, star or delete mail.",
      ),
    },
    {
      service: "gmail",
      access: "write",
      label: `${t("Gmail")} ${t("write")}`,
    },
    {
      service: "calendar",
      access: "read",
      label: `${t("Google Calendar")} ${t("read")}`,
      description: t(
        "Read schedules and free/busy windows; create, update or cancel events.",
      ),
    },
    {
      service: "calendar",
      access: "write",
      label: `${t("Google Calendar")} ${t("write")}`,
    },
  ];

  return (
    <SettingsGroup
      testId="connector-permissions"
      label={t("Read / write Sentinel policies")}
      footer={t(
        "Read actions default to Allow and write actions default to Ask. Each service can be tuned independently; explicit Sentinel rules still take precedence over these defaults.",
      )}
      divided
    >
      {rows.map(({ service, access, label, description }) => {
        const controlId = `connector-permission-${service}-${access}`;
        return (
          <SettingRow
            key={`${service}-${access}`}
            label={
              <FieldLabel
                htmlFor={controlId}
                className="text-body-muse font-normal text-text-primary"
              >
                {label}
              </FieldLabel>
            }
            description={description}
            control={
              <PolicyEffectSelect
                id={controlId}
                testId={controlId}
                ariaLabel={label}
                value={permissions[service][access]}
                disabled={busy !== null}
                onChange={(effect) =>
                  onPermissionChange(service, access, effect)
                }
              />
            }
          />
        );
      })}
    </SettingsGroup>
  );
}
