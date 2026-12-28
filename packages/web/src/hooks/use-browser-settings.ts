import { useCallback, useEffect, useRef, useState } from "react";
import {
  BROWSER_PERMISSION_DEFAULTS,
  type BrowserPermissionEffect,
  type BrowserPermissionKey,
  type BrowserPermissionMatrix,
  type BrowserPermissionsUpdateRequest,
  type BrowserStateDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export function useBrowserSettings() {
  const { t } = useI18n();
  const [values, setValues] = useState<BrowserPermissionMatrix>(() => ({
    ...BROWSER_PERMISSION_DEFAULTS,
  }));
  const [loading, setLoading] = useState(true);
  const [browser, setBrowser] = useState<BrowserStateDto | null>(null);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const clearingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .browserPermissions()
      .then((result) => {
        if (!cancelled && mountedRef.current) setValues({ ...result.permissions });
      })
      .catch((error) => {
        if (!cancelled && mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      })
      .finally(() => {
        if (!cancelled && mountedRef.current) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .browserState()
      .then((result) => {
        if (!cancelled && mountedRef.current) setBrowser(result.browser);
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) setBrowser(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setPermission = useCallback(
    async (key: BrowserPermissionKey, value: BrowserPermissionEffect) => {
      const previous = values[key];
      setValues((current) => ({ ...current, [key]: value }));
      setNotice(null);
      try {
        const patch: BrowserPermissionsUpdateRequest = { [key]: value };
        const result = await api.updateBrowserPermissions(patch);
        if (!mountedRef.current) return;
        setValues({ ...result.permissions });
      } catch (error) {
        if (!mountedRef.current) return;
        setValues((current) => ({ ...current, [key]: previous }));
        setNotice({ kind: "error", text: errorMessage(error) });
      }
    },
    [values],
  );

  const clearCookies = useCallback(async () => {
    if (clearingRef.current) return;
    clearingRef.current = true;
    setClearing(true);
    setNotice(null);
    try {
      await api.clearBrowserCookies();
      if (!mountedRef.current) return;
      setNotice({
        kind: "ok",
        text: t("Browser cookies and site storage cleared. Sandbox workspace is untouched."),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      clearingRef.current = false;
      if (mountedRef.current) setClearing(false);
    }
  }, [t]);

  return {
    values,
    setPermission,
    loading,
    browser,
    clearing,
    notice,
    clearCookies,
  };
}
