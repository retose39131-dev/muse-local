import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import type { AuditLogListResponse } from "@muse/shared";
import { api } from "../lib/api";
import type {
  SentinelAuditExportFormat,
  SentinelAuditQuery,
} from "../lib/api/sentinel";
import { downloadTextFile } from "../lib/download";
import { errorMessage } from "../lib/errors";
import { translateError, type Translate } from "../lib/i18n";
import type { SentinelNotice } from "./use-sentinel-policies";

export interface SentinelAuditFilters {
  decision: string;
  source: string;
  reasonCode: string;
  target: string;
  runId: string;
  from: string;
  to: string;
}

export const EMPTY_AUDIT_FILTERS: SentinelAuditFilters = {
  decision: "",
  source: "",
  reasonCode: "",
  target: "",
  runId: "",
  from: "",
  to: "",
};

export function toSentinelAuditQuery(
  filters: SentinelAuditFilters,
): SentinelAuditQuery {
  return {
    decision: filters.decision,
    source: filters.source,
    reasonCode: filters.reasonCode,
    target: filters.target.trim(),
    runId: filters.runId.trim(),
    from: filters.from.trim(),
    to: filters.to.trim(),
  };
}

export interface UseSentinelAuditOptions {
  mountedRef: RefObject<boolean>;
  setNotice: Dispatch<SetStateAction<SentinelNotice | null>>;
  t: Translate;
}

export function useSentinelAudit({
  mountedRef,
  setNotice,
  t,
}: UseSentinelAuditOptions) {
  const [audit, setAudit] = useState<AuditLogListResponse | null>(null);
  const [filters, setFilters] = useState<SentinelAuditFilters>({
    ...EMPTY_AUDIT_FILTERS,
  });
  const [appliedFilters, setAppliedFilters] = useState<SentinelAuditFilters>({
    ...EMPTY_AUDIT_FILTERS,
  });
  const [exportingFormat, setExportingFormat] =
    useState<SentinelAuditExportFormat | null>(null);

  const auditRequestSeqRef = useRef(0);
  const exportingRef = useRef(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const appliedFiltersRef = useRef(appliedFilters);
  appliedFiltersRef.current = appliedFilters;

  useEffect(() => {
    return () => {
      auditRequestSeqRef.current += 1;
    };
  }, []);

  const beginAuditRequest = useCallback(() => {
    return ++auditRequestSeqRef.current;
  }, []);

  const applyInitialAudit = useCallback(
    (seq: number, result: AuditLogListResponse) => {
      if (seq !== auditRequestSeqRef.current) return;
      setAudit(result);
      setAppliedFilters({ ...EMPTY_AUDIT_FILTERS });
    },
    [],
  );

  const loadAudit = useCallback(
    async (nextFilters: SentinelAuditFilters = appliedFiltersRef.current) => {
      const requestId = ++auditRequestSeqRef.current;
      const snapshot = { ...nextFilters };
      try {
        const result = await api.sentinelAudit(toSentinelAuditQuery(snapshot));
        if (!mountedRef.current || requestId !== auditRequestSeqRef.current) {
          return;
        }
        setAudit(result);
        setAppliedFilters(snapshot);
      } catch (error) {
        if (!mountedRef.current || requestId !== auditRequestSeqRef.current) {
          return;
        }
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    },
    [mountedRef, setNotice],
  );

  const handleApplyFilters = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      await loadAudit(filtersRef.current);
    },
    [loadAudit],
  );

  const handleQuickFilterSource = useCallback(
    (source: string) => {
      const nextFilters = { ...appliedFiltersRef.current, source };
      setFilters(nextFilters);
      void loadAudit(nextFilters);
    },
    [loadAudit],
  );

  const handleResetFilters = useCallback(() => {
    const nextFilters = { ...EMPTY_AUDIT_FILTERS };
    setFilters(nextFilters);
    void loadAudit(nextFilters);
  }, [loadAudit]);

  // Jump from a historical Approval into the Sentinel audit stream for that Run.
  const handleFilterAuditByRun = useCallback(
    (runId: string) => {
      const nextFilters = { ...EMPTY_AUDIT_FILTERS, runId };
      setFilters(nextFilters);
      void loadAudit(nextFilters);
    },
    [loadAudit],
  );

  const handleExportAudit = useCallback(
    async (format: SentinelAuditExportFormat) => {
      if (exportingRef.current) return;
      exportingRef.current = true;
      setExportingFormat(format);
      setNotice(null);
      try {
        const content = await api.exportSentinelAudit(
          toSentinelAuditQuery(appliedFiltersRef.current),
          format,
        );
        if (!mountedRef.current) return;
        downloadTextFile(
          `sentinel-audit-export.${format}`,
          content,
          format === "csv"
            ? "text/csv;charset=utf-8"
            : "application/json;charset=utf-8",
        );
        setNotice({
          kind: "ok",
          text: t("Audit log exported as {format}.", {
            format: format.toUpperCase(),
          }),
        });
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({
          kind: "error",
          text: t("Failed to export audit log: {error}", {
            error: translateError(errorMessage(error)),
          }),
        });
      } finally {
        exportingRef.current = false;
        if (mountedRef.current) setExportingFormat(null);
      }
    },
    [mountedRef, setNotice, t],
  );

  return {
    audit,
    filters,
    appliedFilters,
    exportingFormat,
    setFilters,
    beginAuditRequest,
    applyInitialAudit,
    loadAudit,
    handleApplyFilters,
    handleQuickFilterSource,
    handleResetFilters,
    handleFilterAuditByRun,
    handleExportAudit,
  };
}
