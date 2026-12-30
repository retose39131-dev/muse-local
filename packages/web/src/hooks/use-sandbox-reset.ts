import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export function useSandboxReset() {
  const { t } = useI18n();
  const [clearBrowserProfile, setClearBrowserProfile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleReset = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.resetSandbox({ clearBrowserProfile });
      if (!mountedRef.current) return;
      setNotice({
        kind: "ok",
        text: t(
          result.browserProfileCleared
            ? "Sandbox temporary workspace and browser login state cleared. Published Artifacts remain in the Library."
            : "Sandbox temporary workspace cleared and leftover processes stopped. Published Artifacts and browser login state were preserved.",
        ),
      });
    } catch (error) {
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, [clearBrowserProfile, t]);

  return {
    clearBrowserProfile,
    setClearBrowserProfile,
    busy,
    notice,
    handleReset,
  };
}
