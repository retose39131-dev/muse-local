import { useCallback, useEffect, useRef, useState } from "react";
import type { PassthroughDomainDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export interface PassthroughNotice {
  kind: "ok" | "error";
  text: string;
}

export interface UsePassthroughDomainsOptions {
  onMutated?: () => Promise<void> | void;
  onNotice?: (notice: PassthroughNotice | null) => void;
}

export function usePassthroughDomains(
  options: UsePassthroughDomainsOptions = {},
) {
  const { onMutated, onNotice } = options;
  const { t } = useI18n();
  const [domains, setDomains] = useState<PassthroughDomainDto[]>([]);
  const [domainDraft, setDomainDraft] = useState("");
  const [domainDescriptionDraft, setDomainDescriptionDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<PassthroughNotice | null>(null);

  const mountedRef = useRef(true);
  const busyRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reportNotice = useCallback(
    (next: PassthroughNotice | null) => {
      if (!mountedRef.current) return;
      setNotice(next);
      onNotice?.(next);
    },
    [onNotice],
  );

  const addDomain = useCallback(async () => {
    const domain = domainDraft.trim();
    const description = domainDescriptionDraft.trim();
    if (!domain || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setAdding(true);
    reportNotice(null);
    try {
      const result = await api.createPassthroughDomain({
        domain,
        ...(description ? { description } : {}),
      });
      if (!mountedRef.current) return;
      setDomains((current) => [...current, result.passthroughDomain]);
      setDomainDraft("");
      setDomainDescriptionDraft("");
      await onMutated?.();
    } catch (error) {
      reportNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setAdding(false);
        setBusy(false);
      }
    }
  }, [domainDescriptionDraft, domainDraft, onMutated, reportNotice]);

  const toggleDomain = useCallback(
    async (domain: PassthroughDomainDto, enabled: boolean) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      reportNotice(null);
      try {
        const result = await api.updatePassthroughDomain(domain.id, {
          enabled,
        });
        if (!mountedRef.current) return;
        setDomains((current) =>
          current.map((item) =>
            item.id === domain.id ? result.passthroughDomain : item,
          ),
        );
        reportNotice({
          kind: "ok",
          text: t(
            result.passthroughDomain.enabled
              ? "Passthrough domain enabled."
              : "Passthrough domain paused.",
          ),
        });
        await onMutated?.();
      } catch (error) {
        reportNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [onMutated, reportNotice, t],
  );

  const deleteDomain = useCallback(
    async (id: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      reportNotice(null);
      try {
        await api.deletePassthroughDomain(id);
        if (!mountedRef.current) return;
        setDomains((current) => current.filter((item) => item.id !== id));
        await onMutated?.();
      } catch (error) {
        reportNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [onMutated, reportNotice],
  );

  return {
    domains,
    setDomains,
    domainDraft,
    setDomainDraft,
    domainDescriptionDraft,
    setDomainDescriptionDraft,
    busy,
    adding,
    notice,
    addDomain,
    toggleDomain,
    deleteDomain,
  };
}
