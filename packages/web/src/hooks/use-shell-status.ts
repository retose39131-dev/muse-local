import { useEffect, useState } from "react";
import type {
  AssistantStatusResponse,
  SystemOverviewResponse,
} from "@muse/shared";
import { api } from "../lib/api";

export function useShellStatus(locale: string) {
  const [assistantStatus, setAssistantStatus] =
    useState<AssistantStatusResponse | null>(null);
  const [overview, setOverview] = useState<SystemOverviewResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .systemOverview()
      .then((result) => {
        if (!cancelled) setOverview(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .assistantProfile()
      .then((result) => {
        if (cancelled) return;
        setAssistantStatus((current) =>
          current
            ? { ...current, profile: result.profile }
            : {
                status: "connected",
                profile: result.profile,
                activeRunCount: 0,
                pendingApprovalCount: 0,
                updatedAt: result.profile.updatedAt,
              },
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [locale]);

  return { assistantStatus, setAssistantStatus, overview };
}
