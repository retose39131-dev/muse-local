import { useState } from "react";
import { LogOut, Monitor, Smartphone } from "lucide-react";
import type { OwnerSessionDto } from "@muse/shared";
import { useOwnerSessions } from "../../hooks/use-owner-sessions";
import { localeCode, useI18n } from "../../lib/i18n";
import {
  SettingRow,
  SettingsGroup,
  SettingsSubpageHeader,
} from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ConfirmBar } from "../ui/confirm-bar";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";

export function formatSessionTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(localeCode(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatSessionShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(localeCode(), {
    month: "short",
    day: "numeric",
  });
}

function isMobileUserAgent(userAgent?: string | null): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent ?? "");
}

export function sessionPlatformLabel(userAgent?: string | null): string | null {
  if (!userAgent) return null;
  if (/Android/.test(userAgent)) return "Android";
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iOS";
  if (/Mac OS X|Macintosh/.test(userAgent)) return "macOS";
  if (/Windows/.test(userAgent)) return "Windows";
  if (/Linux/.test(userAgent)) return "Linux";
  return null;
}

export function shortBrowserLabel(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\/|FxiOS\//.test(userAgent)
        ? "Firefox"
        : /Chrome\/|CriOS\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : null;
  const platform = sessionPlatformLabel(userAgent);
  if (!browser) return userAgent.trim();
  return platform ? `${browser} · ${platform}` : browser;
}

export function deviceLabel(
  session: OwnerSessionDto,
  t: (key: string) => string,
): string {
  if (session.userAgent?.trim()) {
    return shortBrowserLabel(session.userAgent.trim());
  }
  return session.current ? t("This browser") : t("Other signed-in device");
}

function sessionSubtitle(session: OwnerSessionDto): string {
  const shortDate = formatSessionShortDate(session.lastSeenAt);
  const platform = sessionPlatformLabel(session.userAgent);
  return platform ? `${shortDate} · ${platform}` : shortDate;
}

export interface SessionRowProps {
  session: OwnerSessionDto;
  disabled: boolean;
  onSelect: (session: OwnerSessionDto) => void;
}

/** Pure presentational clickable row for a single active Owner session. */
export function SessionRow({ session, disabled, onSelect }: SessionRowProps) {
  const { t } = useI18n();
  const mobile = isMobileUserAgent(session.userAgent);
  const DeviceIcon = mobile ? Smartphone : Monitor;

  return (
    <div
      data-testid="session-row"
      data-current={session.current ? "true" : "false"}
      onClick={(event) => {
        if (disabled) return;
        if ((event.target as HTMLElement).closest("button")) return;
        onSelect(session);
      }}
    >
      <SettingRow
        disabled={disabled}
        disclosure="chevron"
        onClick={() => onSelect(session)}
        icon={
          <span
            data-testid="session-device-icon"
            data-device-kind={mobile ? "mobile" : "desktop"}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-10 bg-fill-primary text-text-primary"
          >
            <DeviceIcon className="size-4" aria-hidden="true" />
          </span>
        }
        label={
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate">{deviceLabel(session, t)}</span>
            {session.current ? (
              <Badge tone="accent">{t("Current device")}</Badge>
            ) : null}
          </span>
        }
        description={sessionSubtitle(session)}
      />
    </div>
  );
}

interface DeviceDetailViewProps {
  session: OwnerSessionDto;
  revoking: boolean;
  disabled: boolean;
  confirmCurrent: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  onBack: () => void;
  onRequestConfirm: () => void;
  onCancelConfirm: () => void;
  onRevoke: (session: OwnerSessionDto) => void | Promise<void>;
}

/** Pure presentational drill-down detail view for one Owner session. */
function DeviceDetailView({
  session,
  revoking,
  disabled,
  confirmCurrent,
  notice,
  onBack,
  onRequestConfirm,
  onCancelConfirm,
  onRevoke,
}: DeviceDetailViewProps) {
  const { t } = useI18n();
  const title = deviceLabel(session, t);

  return (
    <>
      <SettingsSubpageHeader
        title={title}
        backLabel={t("Back")}
        backTestId="devices-subpage-back"
        onBack={onBack}
      />
      {notice ? (
        <AlertBanner tone={notice.kind} testId="sessions-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
      <SettingsGroup divided testId="device-detail-meta">
        <SettingRow
          label={t("Device")}
          control={
            <span className="max-w-[240px] truncate text-subheadline text-text-secondary">
              {title}
            </span>
          }
        />
        <SettingRow
          label={t("Signed in")}
          control={
            <span className="text-subheadline text-text-secondary">
              {formatSessionTime(session.createdAt)}
            </span>
          }
        />
        <SettingRow
          label={t("Last seen")}
          control={
            <span className="text-subheadline text-text-secondary">
              {formatSessionTime(session.lastSeenAt)}
            </span>
          }
        />
        <SettingRow
          label={t("Status")}
          control={
            session.current ? (
              <Badge tone="accent">{t("Current device")}</Badge>
            ) : (
              <Badge tone="neutral">{t("Active")}</Badge>
            )
          }
        />
      </SettingsGroup>
      {session.current && confirmCurrent ? (
        <ConfirmBar
          testId="session-revoke-current-confirm"
          tone="danger"
          message={t(
            "Revoking this device will sign you out of this browser immediately.",
          )}
          confirmLabel={revoking ? t("Revoking…") : t("Revoke")}
          cancelLabel={t("Cancel")}
          busy={revoking}
          onCancel={onCancelConfirm}
          onConfirm={() => void onRevoke(session)}
        />
      ) : (
        <SettingsGroup>
          <Button
            type="button"
            variant="ghost-destructive"
            data-testid="session-revoke"
            aria-busy={revoking}
            disabled={disabled}
            onClick={() => {
              if (session.current) {
                onRequestConfirm();
              } else {
                void onRevoke(session);
              }
            }}
            className="h-auto min-h-14 w-full justify-start rounded-12 px-3 text-body-muse font-normal"
          >
            {revoking ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <LogOut data-icon="inline-start" />
            )}
            {revoking ? t("Revoking…") : t("Revoke")}
          </Button>
        </SettingsGroup>
      )}
    </>
  );
}

/** Displays active Owner sessions and drills into per-device details and revocation. */
export function DevicesPanel() {
  const { t } = useI18n();
  const {
    sessions,
    loading,
    busyId,
    revokingOthers,
    notice,
    revoke,
    revokeOthers,
  } = useOwnerSessions();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [confirmCurrentRevoke, setConfirmCurrentRevoke] = useState(false);

  const selectedSession = selectedSessionId
    ? (sessions.find((session) => session.id === selectedSessionId) ?? null)
    : null;
  const hasOtherSessions = sessions.some((session) => !session.current);
  const anyBusy = busyId !== null || revokingOthers;

  return (
    <div data-testid="settings-devices-panel" className="flex flex-col gap-5">
      {selectedSession ? (
        <DeviceDetailView
          session={selectedSession}
          revoking={busyId === selectedSession.id}
          disabled={anyBusy}
          confirmCurrent={confirmCurrentRevoke}
          notice={notice}
          onBack={() => {
            setSelectedSessionId(null);
            setConfirmCurrentRevoke(false);
          }}
          onRequestConfirm={() => setConfirmCurrentRevoke(true)}
          onCancelConfirm={() => setConfirmCurrentRevoke(false)}
          onRevoke={revoke}
        />
      ) : (
        <>
          <p className="text-subheadline text-text-secondary">
            {t(
              "Devices currently signed in to this self-hosted Muse Local instance.",
            )}
          </p>
          {notice ? (
            <AlertBanner tone={notice.kind} testId="sessions-notice">
              {notice.text}
            </AlertBanner>
          ) : null}
          <SettingsGroup
            label={t("Phones and computers")}
            divided
            testId="owner-sessions-list"
          >
            {loading ? (
              <div
                data-testid="sessions-loading"
                role="status"
                aria-busy="true"
                aria-label={t("Loading sessions…")}
                className="flex flex-col gap-2 px-3 py-2"
              >
                {[0, 1].map((index) => (
                  <div
                    key={index}
                    className="flex min-h-16 items-center gap-3 rounded-12 py-2"
                  >
                    <Skeleton className="size-9 shrink-0 rounded-10" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="h-3 w-40 max-w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : sessions.length === 0 ? (
              <EmptyState
                testId="sessions-empty"
                icon={Monitor}
                title={t("No active sessions.")}
                description={t(
                  "Sign in from a browser or device to manage active sessions here.",
                )}
                className="py-6"
              />
            ) : (
              sessions.map((session) => (
                <SessionRow
                  key={session.id}
                  session={session}
                  disabled={anyBusy}
                  onSelect={(item) => {
                    setSelectedSessionId(item.id);
                    setConfirmCurrentRevoke(false);
                  }}
                />
              ))
            )}
          </SettingsGroup>
          {hasOtherSessions ? (
            <SettingsGroup>
              <Button
                type="button"
                variant="ghost-destructive"
                data-testid="sessions-revoke-others"
                aria-busy={revokingOthers}
                disabled={anyBusy}
                onClick={() => void revokeOthers()}
                className="h-auto min-h-14 w-full justify-start rounded-12 px-3 text-body-muse font-normal"
              >
                {revokingOthers ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <LogOut data-icon="inline-start" />
                )}
                {revokingOthers
                  ? t("Signing out other devices…")
                  : t("Sign out other devices")}
              </Button>
            </SettingsGroup>
          ) : null}
        </>
      )}
    </div>
  );
}
