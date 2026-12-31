import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "../lib/api";
import {
  buildSpaceActionCallErrorMessage,
  enqueueSpaceMessage,
  flushSpaceStateKeepalive,
  type SpaceOwnSaveEntry,
  isSpaceRecord,
  parseSpaceIframeMessage,
  planSpaceRealtimeEvent,
  recordOwnSaveEntry,
  recordSpaceActionInvocationResult,
  removeOwnSaveEntry,
  resetOwnSaveEntries,
  selectLoadedSpaceState,
  serializeSpaceState,
  trackInFlightSpaceSave,
  waitForInFlightSpaceSave,
} from "../lib/space-state-protocol";
import { useRealtimeEvents } from "./use-realtime-events";

const SPACE_REALTIME_EVENTS = ["space.action.invoked", "space.state.updated"] as const;

export type SpaceSaveStatus = "idle" | "saving" | "saved" | "error";

/**
 * Loads and persists interactive Space JSON state via
 * `GET/PUT /api/artifacts/:id/state` over fail-closed iframe postMessage.
 */
export function useSpaceState(
  artifactId: string,
  enabled: boolean,
  iframeRef: RefObject<HTMLIFrameElement | null>,
) {
  const [initialState, setInitialState] = useState<Record<string, unknown>>({});
  const [stateReady, setStateReady] = useState(!enabled);
  const [saveStatus, setSaveStatus] = useState<SpaceSaveStatus>("idle");
  const mountedRef = useRef(true);
  const artifactIdRef = useRef(artifactId);
  const saveSeqRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const pendingStateRef = useRef<Record<string, unknown> | null>(null);
  const latestStateRef = useRef<Record<string, unknown>>({});
  const stateReadyRef = useRef(!enabled);
  const iframeReadyRef = useRef(false);
  const queuedMessagesRef = useRef<unknown[]>([]);
  const preReadyStateRef = useRef<Record<string, unknown> | null>(null);
  const preReadyTimestampRef = useRef<string | null>(null);
  const seenInvocationsRef = useRef<Set<string>>(new Set());
  const inFlightLocalSavesRef = useRef(0);
  const ownSaveEntriesRef = useRef<SpaceOwnSaveEntry[]>([]);

  artifactIdRef.current = artifactId;

  const clearSaveTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };
  const clearPendingSave = () => {
    clearSaveTimer();
    pendingStateRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearSaveTimer();
    };
  }, []);

  useEffect(() => {
    iframeReadyRef.current = false;
    queuedMessagesRef.current = [];
    preReadyStateRef.current = null;
    preReadyTimestampRef.current = null;
    seenInvocationsRef.current.clear();
    inFlightLocalSavesRef.current = 0;
    resetOwnSaveEntries(ownSaveEntriesRef.current);
    clearPendingSave();

    if (!enabled) {
      stateReadyRef.current = true;
      setStateReady(true);
      setInitialState({});
      latestStateRef.current = {};
      setSaveStatus("idle");
      return;
    }
    let cancelled = false;
    stateReadyRef.current = false;
    setStateReady(false);
    setSaveStatus("idle");
    Promise.resolve(waitForInFlightSpaceSave(artifactId))
      .catch(() => undefined)
      .then(() => api.artifactState(artifactId))
      .then((res) => {
        if (cancelled) return;
        const fetched = isSpaceRecord(res.state) ? res.state : {};
        const next = selectLoadedSpaceState(fetched, res.updatedAt, {
          state: preReadyStateRef.current,
          timestamp: preReadyTimestampRef.current,
        });
        preReadyStateRef.current = null;
        preReadyTimestampRef.current = null;
        latestStateRef.current = next;
        setInitialState(next);
        stateReadyRef.current = true;
        setStateReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        const next = preReadyStateRef.current ?? {};
        preReadyStateRef.current = null;
        preReadyTimestampRef.current = null;
        latestStateRef.current = next;
        setInitialState(next);
        stateReadyRef.current = true;
        setStateReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [artifactId, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const flush = (nextState: Record<string, unknown>) => {
      const seq = ++saveSeqRef.current;
      const targetId = artifactId;
      const saveEntry = recordOwnSaveEntry(ownSaveEntriesRef.current, serializeSpaceState(nextState));
      inFlightLocalSavesRef.current += 1;
      setSaveStatus("saving");
      const req = api.saveArtifactState(targetId, nextState)
        .then(() => {
          if (mountedRef.current && artifactIdRef.current === targetId && saveSeqRef.current === seq) {
            setSaveStatus("saved");
          }
        })
        .catch(() => {
          removeOwnSaveEntry(ownSaveEntriesRef.current, saveEntry);
          if (mountedRef.current && artifactIdRef.current === targetId && saveSeqRef.current === seq) {
            setSaveStatus("error");
          }
        });
      trackInFlightSpaceSave(targetId, req, () => {
        if (artifactIdRef.current === targetId) {
          inFlightLocalSavesRef.current = Math.max(0, inFlightLocalSavesRef.current - 1);
        }
      });
    };

    const onMessage = (event: MessageEvent) => {
      // Fail closed: reject messages unless sourced from the sandboxed Space iframe.
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      if (event.origin !== "null") return;
      const message = parseSpaceIframeMessage(event.data, artifactId);
      if (!message) return;

      if (message.kind === "ready") {
        iframeReadyRef.current = true;
        const queued = queuedMessagesRef.current.splice(0, queuedMessagesRef.current.length);
        for (const queuedMessage of queued) frameWindow.postMessage(queuedMessage, "*");
        return;
      }

      if (message.kind === "action-call") {
        const call = message.call;
        void api.invokeSpaceAction(artifactId, call.action, call.input)
          .then((res) => {
            if (!mountedRef.current || artifactIdRef.current !== artifactId) return;
            const result = recordSpaceActionInvocationResult({
              spaceId: artifactId,
              requestId: call.requestId,
              response: res,
              seenInvocations: seenInvocationsRef.current,
            });
            if (result.nextState) {
              clearPendingSave();
              latestStateRef.current = result.nextState;
            }
            if (iframeRef.current?.contentWindow === frameWindow) {
              frameWindow.postMessage(result.message, "*");
            }
          })
          .catch((caught: unknown) => {
            if (!mountedRef.current || artifactIdRef.current !== artifactId) return;
            const errorMessage = caught instanceof Error ? caught.message : "Space action failed";
            if (iframeRef.current?.contentWindow === frameWindow) {
              frameWindow.postMessage(
                buildSpaceActionCallErrorMessage(artifactId, call.requestId, errorMessage),
                "*",
              );
            }
          });
        return;
      }

      latestStateRef.current = message.state;
      pendingStateRef.current = message.state;
      clearSaveTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const latest = pendingStateRef.current;
        pendingStateRef.current = null;
        if (latest) flush(latest);
      }, 180);
    };

    const flushPendingOnExit = () => {
      clearSaveTimer();
      const pending = pendingStateRef.current;
      pendingStateRef.current = null;
      if (pending) flushSpaceStateKeepalive(artifactId, pending);
    };

    window.addEventListener("message", onMessage);
    window.addEventListener("beforeunload", flushPendingOnExit);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("beforeunload", flushPendingOnExit);
      flushPendingOnExit();
    };
  }, [artifactId, enabled, iframeRef]);

  useRealtimeEvents(SPACE_REALTIME_EVENTS, (event) => {
    if (!enabled || event.artifactId !== artifactId) return;
    const frameWindow = iframeRef.current?.contentWindow;
    const canDeliver = stateReadyRef.current && iframeReadyRef.current && Boolean(frameWindow);
    const plan = planSpaceRealtimeEvent({
      artifactId,
      event,
      stateReady: stateReadyRef.current,
      latestState: latestStateRef.current,
      hasPendingSave: pendingStateRef.current !== null,
      inFlightLocalSaves: inFlightLocalSavesRef.current,
      ownSaveEntries: ownSaveEntriesRef.current,
      seenInvocations: seenInvocationsRef.current,
    });
    if (!plan) return;
    if (plan.clearPendingSave) clearPendingSave();
    if (plan.storePreReady) {
      preReadyStateRef.current = plan.preReadyState;
      preReadyTimestampRef.current = plan.preReadyTimestamp;
    }
    if (plan.latestState) latestStateRef.current = plan.latestState;
    if (!plan.message) return;
    if (canDeliver && frameWindow) {
      frameWindow.postMessage(plan.message, "*");
    } else {
      enqueueSpaceMessage(queuedMessagesRef.current, plan.message);
    }
  });

  return { initialState, latestStateRef, stateReady, saveStatus };
}
