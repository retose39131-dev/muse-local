import type {
  ConnectorAccess,
  ConnectorPermissionsDto,
  ConnectorServiceId,
  PolicyEffect,
} from "@muse/shared";
import { ShieldCheck } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { SectionCard } from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Select } from "../ui/select";

const SERVICE_LABELS: Record<
  ConnectorServiceId,
  { title: string; description: string }
> = {
  gmail: {
    title: "Gmail",
    description:
      "List, search and read messages; create drafts, send, archive, star or delete mail.",
  },
  calendar: {
    title: "Google Calendar",
    description:
      "Read schedules and free/busy windows; create, update or cancel events.",
  },
};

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
  return (
    <SectionCard
      data-testid="connector-permissions"
      className="mt-5"
      title={t("Read / write Sentinel policies")}
      description={t(
        "Read actions default to Allow and write actions default to Ask. Each service can be tuned independently; explicit Sentinel rules still take precedence over these defaults.",
      )}
      icon={<ShieldCheck className="size-[18px]" />}
    >
      <FieldGroup className="gap-3 px-2.5 pb-2.5">
        {(Object.keys(SERVICE_LABELS) as ConnectorServiceId[]).map((service) => (
          <div key={service} className="rounded-12 bg-fill-primary p-4">
            <div>
              <h3 className="text-body-emphasized text-text-primary">
                {t(SERVICE_LABELS[service].title)}
              </h3>
              <p className="mt-0.5 text-footnote leading-5 text-text-secondary">
                {t(SERVICE_LABELS[service].description)}
              </p>
            </div>
            <FieldGroup columns={2} className="mt-3">
              {(["read", "write"] as ConnectorAccess[]).map((access) => (
                <FormField
                  key={access}
                  label={`${service} ${t(access)}`}
                  htmlFor={`connector-permission-${service}-${access}`}
                >
                  <Select
                    id={`connector-permission-${service}-${access}`}
                    data-testid={`connector-permission-${service}-${access}`}
                    value={permissions[service][access]}
                    disabled={busy !== null}
                    onChange={(event) =>
                      onPermissionChange(
                        service,
                        access,
                        event.target.value as PolicyEffect,
                      )
                    }
                    className="w-full"
                  >
                    {EFFECT_OPTIONS.map((effect) => (
                      <option key={effect} value={effect}>
                        {t(EFFECT_LABELS[effect])}
                      </option>
                    ))}
                  </Select>
                </FormField>
              ))}
            </FieldGroup>
          </div>
        ))}
      </FieldGroup>
    </SectionCard>
  );
}
