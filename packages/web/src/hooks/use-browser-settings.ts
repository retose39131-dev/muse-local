import { useCallback, useEffect, useRef, useState } from "react";
import {
  BROWSER_PERMISSION_DEFAULTS,
  BROWSER_PERMISSION_KEYS,
  type BrowserPermissionEffect,
  type BrowserPermissionKey,
  type BrowserPermissionMatrix,
  type BrowserPermissionsUpdateRequest,
  type BrowserStateDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

function createZeroPermSeq(): Record<BrowserPermissionKey, number> {
  return {
    visit: 0,
    form: 0,
    download: 0,
    upload: 0,
    credentials: 0,
  };
}

export function useBrowserSettings() {
  const { t } = useI18n();
  const [values, setValues] = useState<BrowserPermissionMatrix>(() => ({
    ...BROWSER_PERMISSION_DEFAULTS,
  }));
  const [loading, setLoading] = useState(true);
  const [browser, setBrowser] = useState<BrowserStateDto | null>(null);
  const [clearing, setClearing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const permSeqRef = useRef<Record<BrowserPermissionKey, number>>(
    createZeroPermSeq(),
  );
  const committedSeqRef = useRef<Record<BrowserPermissionKey, number>>(
    createZeroPermSeq(),
  );
  const rolledBackSeqRef = useRef<Record<BrowserPermissionKey, number>>(
    createZeroPermSeq(),
  );
  const committedRef = useRef<BrowserPermissionMatrix>({
    ...BROWSER_PERMISSION_DEFAULTS,
  });
  const clearingRef = useRef(false);
  const resettingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    const requestId = ++loadSeqRef.current;
    api
      .browserPermissions()
      .then((result) => {
        if (!mountedRef.current || requestId !== loadSeqRef.current) return;
        for (const key of BROWSER_PERMISSION_KEYS) {
          if (committedSeqRef.current[key] === 0) {
            committedRef.current[key] = result.permissions[key];
          }
        }
        setValues((current) => {
          const next: BrowserPermissionMatrix = { ...current };
          for (const key of BROWSER_PERMISSION_KEYS) {
            if (permSeqRef.current[key] === 0) {
              next[key] = result.permissions[key];
            }
          }
          return next;
        });
      })
      .catch((error) => {
        if (!mountedRef.current || requestId !== loadSeqRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      })
      .finally(() => {
        if (mountedRef.current && requestId === loadSeqRef.current) {
          setLoading(false);
        }
      });

    api
      .browserState()
      .then((result) => {
        if (!mountedRef.current || requestId !== loadSeqRef.current) return;
        setBrowser(result.browser);
      })
      .catch(() => {
        if (!mountedRef.current || requestId !== loadSeqRef.current) return;
        setBrowser(null);
      });

    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const setPermission = useCallback(
    async (key: BrowserPermissionKey, value: BrowserPermissionEffect) => {
      const seq = ++permSeqRef.current[key];
      rolledBackSeqRef.current[key] = 0;
      setValues((current) => ({ ...current, [key]: value }));
      setNotice(null);
      try {
        const patch: BrowserPermissionsUpdateRequest = { [key]: value };
        const result = await api.updateBrowserPermissions(patch);
        if (!mountedRef.current) return;
        const confirmed = result.permissions[key];
        const isNewerCommit = seq > committedSeqRef.current[key];
        if (isNewerCommit) {
          committedSeqRef.current[key] = seq;
          committedRef.current[key] = confirmed;
        }
        if (
          seq === permSeqRef.current[key] ||
          (isNewerCommit &&
            rolledBackSeqRef.current[key] === permSeqRef.current[key])
        ) {
          setValues((current) => ({ ...current, [key]: confirmed }));
        }
      } catch (error) {
        if (!mountedRef.current || seq !== permSeqRef.current[key]) return;
        rolledBackSeqRef.current[key] = seq;
        const fallback = committedRef.current[key];
        setValues((current) => ({ ...current, [key]: fallback }));
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    },
    [],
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
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      clearingRef.current = false;
      if (mountedRef.current) setClearing(false);
    }
  }, [t]);

  const resetDefaults = useCallback(async () => {
    if (resettingRef.current) return;
    resettingRef.current = true;
    setResetting(true);
    setNotice(null);
    const seqs: Record<BrowserPermissionKey, number> = createZeroPermSeq();
    for (const key of BROWSER_PERMISSION_KEYS) {
      seqs[key] = ++permSeqRef.current[key];
      rolledBackSeqRef.current[key] = 0;
    }
    setValues({ ...BROWSER_PERMISSION_DEFAULTS });
    try {
      const result = await api.updateBrowserPermissions({
        ...BROWSER_PERMISSION_DEFAULTS,
      });
      if (!mountedRef.current) return;
      for (const key of BROWSER_PERMISSION_KEYS) {
        const confirmed = result.permissions[key];
        if (seqs[key] > committedSeqRef.current[key]) {
          committedSeqRef.current[key] = seqs[key];
          committedRef.current[key] = confirmed;
        }
      }
      setValues((current) => {
        const next: BrowserPermissionMatrix = { ...current };
        for (const key of BROWSER_PERMISSION_KEYS) {
          if (seqs[key] === permSeqRef.current[key]) {
            next[key] = result.permissions[key];
          }
        }
        return next;
      });
      setNotice({
        kind: "ok",
        text: t("Approval defaults restored."),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setValues((current) => {
        const next: BrowserPermissionMatrix = { ...current };
        for (const key of BROWSER_PERMISSION_KEYS) {
          if (seqs[key] === permSeqRef.current[key]) {
            rolledBackSeqRef.current[key] = seqs[key];
            next[key] = committedRef.current[key];
          }
        }
        return next;
      });
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      resettingRef.current = false;
      if (mountedRef.current) setResetting(false);
    }
  }, [t]);

  return {
    values,
    setPermission,
    loading,
    browser,
    clearing,
    resetting,
    notice,
    clearCookies,
    resetDefaults,
  };
}
