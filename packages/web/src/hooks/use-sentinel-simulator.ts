import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SentinelActionKind,
  SentinelSimulateResponse,
  SentinelSimulateTaintMode,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

export interface SentinelSimulatorDraft {
  actionKind: SentinelActionKind;
  target: string;
  method: string;
  path: string;
  taintMode: SentinelSimulateTaintMode;
}

export const EMPTY_SENTINEL_SIMULATOR_DRAFT: SentinelSimulatorDraft = {
  actionKind: "http",
  target: "example.com",
  method: "GET",
  path: "/",
  taintMode: "none",
};

export function useSentinelSimulator() {
  const [draft, setDraft] = useState<SentinelSimulatorDraft>(
    EMPTY_SENTINEL_SIMULATOR_DRAFT,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SentinelSimulateResponse | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(
    () => () => {
      requestSeqRef.current += 1;
    },
    [],
  );

  const patchDraft = useCallback((patch: Partial<SentinelSimulatorDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
  }, []);

  const runSimulation = useCallback(
    async (nextDraft: SentinelSimulatorDraft) => {
      const requestId = ++requestSeqRef.current;
      setBusy(true);
      setError(null);
      try {
        const response = await api.simulateSentinelPolicy({
          actionKind: nextDraft.actionKind,
          target: nextDraft.target.trim(),
          method: nextDraft.method.trim(),
          path: nextDraft.path.trim() || null,
          taintMode: nextDraft.taintMode,
        });
        if (requestId !== requestSeqRef.current) return;
        setResult(response);
      } catch (caught) {
        if (requestId !== requestSeqRef.current) return;
        setResult(null);
        setError(errorMessage(caught));
      } finally {
        if (requestId === requestSeqRef.current) setBusy(false);
      }
    },
    [],
  );

  const handleSimulate = useCallback(
    () => runSimulation(draft),
    [draft, runSimulation],
  );

  const simulateDraft = useCallback(
    (nextDraft: SentinelSimulatorDraft) => {
      setDraft(nextDraft);
      return runSimulation(nextDraft);
    },
    [runSimulation],
  );

  const resetSimulator = useCallback(() => {
    requestSeqRef.current += 1;
    setDraft(EMPTY_SENTINEL_SIMULATOR_DRAFT);
    setError(null);
    setResult(null);
    setBusy(false);
  }, []);

  return {
    draft,
    patchDraft,
    busy,
    error,
    result,
    handleSimulate,
    simulateDraft,
    resetSimulator,
  };
}
