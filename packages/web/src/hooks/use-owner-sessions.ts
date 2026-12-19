import { useCallback, useEffect, useState } from "react";
import type { OwnerSessionDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export function useOwnerSessions() {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<OwnerSessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.sessions();
      setSessions(result.sessions);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = useCallback(
    async (session: OwnerSessionDto) => {
      if (busyId) return;
      setBusyId(session.id);
      setNotice(null);
      try {
        await api.revokeSession(session.id);
        if (session.current) {
          setNotice({ kind: "ok", text: t("Current session revoked.") });
          if (typeof window !== "undefined") {
            window.location.reload();
          }
          return;
        }
        setSessions((current) => current.filter((item) => item.id !== session.id));
        setNotice({ kind: "ok", text: t("Session revoked.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, t],
  );

  return { sessions, loading, busyId, notice, revoke };
}
