import { useRef, useState } from "react";
import {
  BROWSER_PERMISSION_DEFAULTS,
  BROWSER_PERMISSION_KEYS,
  type BrowserPermissionEffect,
  type BrowserPermissionKey,
} from "@muse/shared";
import { useBrowserSettings } from "../../hooks/use-settings-panels";
import { browserIsAvailable } from "../../lib/browser-activity";
import { useI18n } from "../../lib/i18n";
import { BrowserAvailabilityNotice } from "../common/browser-availability-notice";
import {
  SettingRow,
  SettingsGroup,
  SettingsSelectRow,
  type SettingsSelectOption,
} from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { ConfirmBar } from "../ui/confirm-bar";
import { Spinner } from "../ui/spinner";

export interface BrowserPermissionItem {
  id: BrowserPermissionKey;
  label: string;
  description: string;
}

const VISIT_PERMISSION_ITEM: BrowserPermissionItem = {
  id: "visit",
  label: "Visit websites",
  description: "Open pages and read their content inside the Sandbox browser.",
};

const FORM_PERMISSION_ITEM: BrowserPermissionItem = {
  id: "form",
  label: "Submit forms",
  description: "Submit forms, place orders or send messages on a page.",
};

const DOWNLOAD_PERMISSION_ITEM: BrowserPermissionItem = {
  id: "download",
  label: "Download files",
  description: "Download remote files into the Sandbox workspace.",
};

const UPLOAD_PERMISSION_ITEM: BrowserPermissionItem = {
  id: "upload",
  label: "Upload files",
  description: "Upload workspace files to a website.",
};

const CREDENTIALS_PERMISSION_ITEM: BrowserPermissionItem = {
  id: "credentials",
  label: "Fill saved credentials",
  description:
    "Fill passwords or payment details. Takeover is always recommended.",
};

export const BROWSER_PERMISSION_ITEMS: BrowserPermissionItem[] = [
  VISIT_PERMISSION_ITEM,
  FORM_PERMISSION_ITEM,
  DOWNLOAD_PERMISSION_ITEM,
  UPLOAD_PERMISSION_ITEM,
  CREDENTIALS_PERMISSION_ITEM,
];

const READ_PERMISSION_ITEMS: readonly BrowserPermissionItem[] = [
  VISIT_PERMISSION_ITEM,
];

const WRITE_PERMISSION_ITEMS: readonly BrowserPermissionItem[] = [
  CREDENTIALS_PERMISSION_ITEM,
  FORM_PERMISSION_ITEM,
  DOWNLOAD_PERMISSION_ITEM,
  UPLOAD_PERMISSION_ITEM,
];

/** Settings panel for Live Browser availability, Sentinel permissions, and cookie cleanup. */
export function BrowserSettingsPanel() {
  const { t, locale } = useI18n();
  const {
    values,
    setPermission,
    loading,
    browser,
    clearing,
    notice,
    clearCookies,
  } = useBrowserSettings();
  const [confirmClearCookies, setConfirmClearCookies] = useState(false);
  const [resetting, setResetting] = useState(false);
  const resettingRef = useRef(false);

  const effectOptions: readonly SettingsSelectOption[] = [
    {
      value: "allow",
      label: locale === "zh-CN" ? t("Browser allow") : t("Allow"),
    },
    {
      value: "ask",
      label: locale === "zh-CN" ? t("Browser ask") : t("Ask"),
    },
    {
      value: "deny",
      label: locale === "zh-CN" ? t("Browser deny") : t("Deny"),
    },
  ];

  const handleResetDefaults = async () => {
    if (resettingRef.current) return;
    resettingRef.current = true;
    setResetting(true);
    try {
      await Promise.all(
        BROWSER_PERMISSION_KEYS.map((key) =>
          setPermission(key, BROWSER_PERMISSION_DEFAULTS[key]),
        ),
      );
    } finally {
      resettingRef.current = false;
      setResetting(false);
    }
  };

  return (
    <div data-testid="settings-browser-panel" className="flex flex-col gap-5">
      <SettingsGroup label={t("Read permissions")} divided>
        {READ_PERMISSION_ITEMS.map((item) => (
          <SettingsSelectRow
            key={item.id}
            id={`browser-permission-${item.id}`}
            testId={`browser-permission-${item.id}`}
            label={t(item.label)}
            ariaLabel={t(item.label)}
            value={values[item.id] ?? "ask"}
            disabled={loading || resetting}
            options={effectOptions}
            onValueChange={(next) =>
              void setPermission(item.id, next as BrowserPermissionEffect)
            }
          />
        ))}
      </SettingsGroup>

      <SettingsGroup label={t("Write & delete permissions")} divided>
        {WRITE_PERMISSION_ITEMS.map((item) => (
          <SettingsSelectRow
            key={item.id}
            id={`browser-permission-${item.id}`}
            testId={`browser-permission-${item.id}`}
            label={t(item.label)}
            ariaLabel={t(item.label)}
            value={values[item.id] ?? "ask"}
            disabled={loading || resetting}
            options={effectOptions}
            onValueChange={(next) =>
              void setPermission(item.id, next as BrowserPermissionEffect)
            }
          />
        ))}
      </SettingsGroup>

      <SettingsGroup label={t("Sandbox browser")} divided>
        <SettingRow
          label={t("Live Browser")}
          description={
            browser && !browserIsAvailable(browser) ? (
              <BrowserAvailabilityNotice
                compact
                testId="settings-browser-availability"
                availability={browser.availability}
                detail={browser.detail}
              />
            ) : (
              t(
                "Watch the Sandbox browser in real time or Takeover when you need to type sensitive details.",
              )
            )
          }
          control={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="settings-open-browser"
              className="rounded-full"
              onClick={() => {
                window.dispatchEvent(new CustomEvent("muse-open-browser"));
              }}
            >
              {t("Open Live Browser")}
            </Button>
          }
        />

        <SettingRow
          label={t("Reset to defaults")}
          control={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="browser-reset-defaults"
              aria-busy={resetting}
              disabled={loading || resetting}
              onClick={() => void handleResetDefaults()}
            >
              {resetting ? <Spinner data-icon="inline-start" /> : null}
              {resetting ? t("Resetting…") : t("Reset")}
            </Button>
          }
        />

        <SettingRow
          danger
          label={t("Clear browser cookies")}
          description={t(
            "Wipe cookies and site storage without resetting the Sandbox workspace.",
          )}
          control={
            <Button
              type="button"
              variant="ghost-destructive"
              size="sm"
              data-testid="browser-clear-cookies"
              aria-busy={clearing}
              disabled={clearing}
              onClick={() => setConfirmClearCookies(true)}
            >
              {clearing ? <Spinner data-icon="inline-start" /> : null}
              {clearing ? t("Clearing…") : t("Clear cookies")}
            </Button>
          }
        />
      </SettingsGroup>

      {confirmClearCookies ? (
        <ConfirmBar
          testId="browser-clear-cookies-confirm"
          busy={clearing}
          message={t(
            "Clear all browser cookies and site storage? Sandbox files and Artifacts stay.",
          )}
          confirmLabel={clearing ? t("Clearing…") : t("Clear cookies")}
          cancelLabel={t("Cancel")}
          onConfirm={() => {
            void clearCookies().finally(() => {
              setConfirmClearCookies(false);
            });
          }}
          onCancel={() => setConfirmClearCookies(false)}
        />
      ) : null}

      {notice ? (
        <AlertBanner tone={notice.kind} testId="browser-settings-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
    </div>
  );
}
