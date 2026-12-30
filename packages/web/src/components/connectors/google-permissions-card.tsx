import type {
  ConnectorAccess,
  ConnectorPermissionsDto,
  ConnectorServiceId,
  PolicyEffect,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { SettingsGroup, SettingsSelectRow } from "../common/setting-row";

const EFFECT_LABELS: Record<PolicyEffect, string> = {
  allow: "Allow",
  ask: "Ask",
  deny: "Deny",
};

const EFFECT_OPTIONS: PolicyEffect[] = ["allow", "ask", "deny"];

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
  const options = EFFECT_OPTIONS.map((effect) => ({
    value: effect,
    label: t(EFFECT_LABELS[effect]),
  }));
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
      {rows.map(({ service, access, label, description }) => (
        <SettingsSelectRow
          key={`${service}-${access}`}
          id={`connector-permission-${service}-${access}`}
          testId={`connector-permission-${service}-${access}`}
          label={label}
          ariaLabel={label}
          description={description}
          value={permissions[service][access]}
          options={options}
          disabled={busy !== null}
          onValueChange={(value) =>
            onPermissionChange(service, access, value as PolicyEffect)
          }
        />
      ))}
    </SettingsGroup>
  );
}
