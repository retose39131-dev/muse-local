import { useState } from "react";
import { Cookie, Globe } from "lucide-react";
import type {
  BrowserPermissionEffect,
  BrowserPermissionKey,
} from "@muse/shared";
import { useBrowserSettings } from "../../hooks/use-settings-panels";
import { browserIsAvailable } from "../../lib/browser-activity";
import { useI18n } from "../../lib/i18n";
import { BrowserAvailabilityNotice } from "../common/browser-availability-notice";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { ConfirmBar } from "../ui/confirm-bar";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";

export interface BrowserPermissionItem {
  id: BrowserPermissionKey;
  label: string;
  description: string;
}

export const BROWSER_PERMISSION_ITEMS: BrowserPermissionItem[] = [
  {
    id: "visit",
    label: "Visit websites",
    description: "Open pages and read their content inside the Sandbox browser.",
  },
  {
    id: "form",
    label: "Submit forms",
    description: "Submit forms, place orders or send messages on a page.",
  },
  {
    id: "download",
    label: "Download files",
    description: "Download remote files into the Sandbox workspace.",
  },
  {
    id: "upload",
    label: "Upload files",
    description: "Upload workspace files to a website.",
  },
  {
    id: "credentials",
    label: "Fill credentials",
    description:
      "Fill passwords or payment details. Takeover is always recommended.",
  },
];

/** Settings panel for Live Browser availability, Sentinel permissions, and cookie cleanup. */
export function BrowserSettingsPanel() {
  const { t } = useI18n();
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

  return (
    <div data-testid="settings-browser-panel" className="flex flex-col gap-5">
      <Card variant="grouped">
        <CardHeader className="flex-row items-center gap-3 p-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-fill-primary text-text-primary shadow-sm">
            <Globe className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <CardTitle className="text-[14px]">{t("Live Browser")}</CardTitle>
            <CardDescription>
              {t(
                "Watch the Sandbox browser in real time or Takeover when you need to type sensitive details.",
              )}
            </CardDescription>
            {browser && !browserIsAvailable(browser) ? (
              <BrowserAvailabilityNotice
                compact
                testId="settings-browser-availability"
                availability={browser.availability}
                detail={browser.detail}
                className="mt-1"
              />
            ) : null}
          </div>
          <Button
            type="button"
            size="sm"
            data-testid="settings-open-browser"
            onClick={() => {
              window.dispatchEvent(new CustomEvent("muse-open-browser"));
            }}
          >
            {t("Open Live Browser")}
          </Button>
        </CardHeader>
      </Card>

      <Card variant="grouped">
        <CardHeader className="p-3 pb-0">
          <CardTitle className="text-[13.5px]">
            {t("Browser permission matrix")}
          </CardTitle>
          <CardDescription>
            {t(
              "Choose how browser actions are governed by Sentinel before Muse runs them.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-3 pt-3">
          <div className="divide-y divide-fill-divider">
            {BROWSER_PERMISSION_ITEMS.map((item) => {
              const value = values[item.id] ?? "ask";
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-text-primary">
                      {t(item.label)}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-text-secondary">
                      {t(item.description)}
                    </p>
                  </div>
                  <Select
                    data-testid={`browser-permission-${item.id}`}
                    aria-label={t(item.label)}
                    value={value}
                    disabled={loading}
                    onChange={(event) =>
                      void setPermission(
                        item.id,
                        event.target.value as BrowserPermissionEffect,
                      )
                    }
                    className="h-8 rounded-lg border border-transparent bg-fill-primary px-2.5 text-[12px] text-text-primary shadow-sm outline-none"
                  >
                    <option value="allow">{t("Allow")}</option>
                    <option value="ask">{t("Ask")}</option>
                    <option value="deny">{t("Deny")}</option>
                  </Select>
                </div>
              );
            })}
          </div>
          {notice ? (
            <AlertBanner
              tone={notice.kind}
              testId="browser-settings-notice"
              className="mt-3"
            >
              {t(notice.text)}
            </AlertBanner>
          ) : null}
        </CardContent>
      </Card>

      <Card variant="grouped">
        <CardHeader className="flex-row items-center gap-3 p-3">
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-fill-primary text-text-primary shadow-sm">
            <Cookie className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <CardTitle className="text-[14px]">
              {t("Clear browser cookies")}
            </CardTitle>
            <CardDescription>
              {t(
                "Wipe cookies and site storage without resetting the Sandbox workspace.",
              )}
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="browser-clear-cookies"
            aria-busy={clearing}
            disabled={clearing}
            onClick={() => setConfirmClearCookies(true)}
            className="rounded-full"
          >
            {clearing ? <Spinner data-icon="inline-start" /> : null}
            {clearing ? t("Clearing…") : t("Clear cookies")}
          </Button>
        </CardHeader>
        {confirmClearCookies ? (
          <CardContent className="px-3 pb-3 pt-0">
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
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
