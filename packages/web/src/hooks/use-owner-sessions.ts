import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnerSessionDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export interface UseOwnerSessionsOptions {
  reload?: () => void;
}

export function useOwnerSessions(options?: UseOwnerSessionsOptions) {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<OwnerSessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);
  const reloadRef = useRef(options?.reload);
  reloadRef.current = options?.reload;

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const result = await api.sessions();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setSessions(result.sessions);
    } catch (error) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  const revoke = useCallback(
    async (session: OwnerSessionDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(session.id);
      setNotice(null);
      try {
        await api.revokeSession(session.id);
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        if (session.current) {
          setNotice({ kind: "ok", text: t("Current session revoked.") });
          if (reloadRef.current) {
            reloadRef.current();
          } else if (typeof window !== "undefined") {
            window.location.reload();
          }
          return;
        }
        setSessions((current) =>
          current.filter((item) => item.id !== session.id),
        );
        setNotice({ kind: "ok", text: t("Session revoked.") });
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyId(null);
      }
    },
    [t],
  );

  const revokeOthers = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRevokingOthers(true);
    setNotice(null);
    try {
      const result = await api.revokeOtherSessions();
      if (!mountedRef.current) return;
      loadSeqRef.current += 1;
      setLoading(false);
      setSessions((current) => current.filter((item) => item.current));
      setNotice({
        kind: "ok",
        text:
          result.revoked === 0
            ? t("No other active sessions to sign out.")
            : result.revoked === 1
              ? t("Signed out 1 other device.")
              : t("Signed out {count} other devices.", {
                  count: result.revoked,
                }),
      });
    } catch (error) {
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setRevokingOthers(false);
    }
  }, [t]);

  return {
    sessions,
    loading,
    busyId,
    revokingOthers,
    notice,
    revoke,
    revokeOthers,
  };
}
