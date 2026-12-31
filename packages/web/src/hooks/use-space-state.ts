import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "../lib/api";
import { useRealtimeEvents } from "./use-realtime-events";

const SPACE_REALTIME_EVENTS = [
  "space.action.invoked",
  "space.state.updated",
] as const;

export type SpaceSaveStatus = "idle" | "saving" | "saved" | "error";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Tracks in-flight saves per artifactId so closing and immediately reopening
// the same Space awaits the pending PUT before reading state back.
const inFlightSaves = new Map<string, Promise<unknown>>();

function flushKeepaliveSave(
  artifactId: string,
  state: Record<string, unknown>,
): void {
  const promise = fetch(
    `/api/artifacts/${encodeURIComponent(artifactId)}/state`,
    {
      method: "PUT",
      credentials: "same-origin",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state }),
    },
  ).catch(() => undefined);
  inFlightSaves.set(artifactId, promise);
  void promise.finally(() => {
    if (inFlightSaves.get(artifactId) === promise) {
      inFlightSaves.delete(artifactId);
    }
  });
}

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

  artifactIdRef.current = artifactId;

  const clearPendingSave = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingStateRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      setStateReady(true);
      setInitialState({});
      latestStateRef.current = {};
      setSaveStatus("idle");
      return;
    }
    let cancelled = false;
    setStateReady(false);
    setSaveStatus("idle");
    const pendingSave = inFlightSaves.get(artifactId);
    Promise.resolve(pendingSave)
      .catch(() => undefined)
      .then(() => api.artifactState(artifactId))
      .then((res) => {
        if (cancelled) return;
        const next = isRecord(res.state) ? res.state : {};
        latestStateRef.current = next;
        setInitialState(next);
        setStateReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        latestStateRef.current = {};
        setInitialState({});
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
      setSaveStatus("saving");
      const req = api
        .saveArtifactState(targetId, nextState)
        .then(() => {
          if (
            mountedRef.current &&
            artifactIdRef.current === targetId &&
            saveSeqRef.current === seq
          ) {
            setSaveStatus("saved");
          }
        })
        .catch(() => {
          if (
            mountedRef.current &&
            artifactIdRef.current === targetId &&
            saveSeqRef.current === seq
          ) {
            setSaveStatus("error");
          }
        });
      inFlightSaves.set(targetId, req);
      void req.finally(() => {
        if (inFlightSaves.get(targetId) === req) {
          inFlightSaves.delete(targetId);
        }
      });
    };

    const onMessage = (event: MessageEvent) => {
      // Fail closed: reject messages unless sourced from the mounted Space iframe.
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      const data: unknown = event.data;
      if (!isRecord(data) || data.spaceId !== artifactId) return;

      if (data.type === "muse:space-action-call") {
        if (
          typeof data.requestId !== "string" ||
          !data.requestId ||
          typeof data.action !== "string" ||
          !data.action
        ) {
          return;
        }
        const requestId = data.requestId;
        const actionName = data.action;
        const input = isRecord(data.input) ? data.input : {};
        void api
          .invokeSpaceAction(artifactId, actionName, input)
          .then((res) => {
            if (!mountedRef.current || artifactIdRef.current !== artifactId) {
              return;
            }
            if (isRecord(res.state)) {
              clearPendingSave();
              latestStateRef.current = res.state;
            }
            if (iframeRef.current?.contentWindow === frameWindow) {
              frameWindow.postMessage(
                {
                  type: "muse:space-action-result",
                  spaceId: artifactId,
                  requestId,
                  ok: res.ok,
                  result: res.result,
                  state: res.state,
                  error: res.error,
                },
                "*",
              );
            }
          })
          .catch((caught: unknown) => {
            if (!mountedRef.current || artifactIdRef.current !== artifactId) {
              return;
            }
            const message =
              caught instanceof Error ? caught.message : "Space action failed";
            if (iframeRef.current?.contentWindow === frameWindow) {
              frameWindow.postMessage(
                {
                  type: "muse:space-action-result",
                  spaceId: artifactId,
                  requestId,
                  ok: false,
                  error: message,
                },
                "*",
              );
            }
          });
        return;
      }

      if (data.type !== "muse:space-state") return;
      if (!isRecord(data.state)) return;
      latestStateRef.current = data.state;
      pendingStateRef.current = data.state;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const latest = pendingStateRef.current;
        pendingStateRef.current = null;
        if (latest) flush(latest);
      }, 180);
    };

    const flushPendingOnExit = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const pending = pendingStateRef.current;
      pendingStateRef.current = null;
      if (pending) flushKeepaliveSave(artifactId, pending);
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
    if (!enabled) return;
    if (event.artifactId !== artifactId) return;
    const frameWindow = iframeRef.current?.contentWindow;
    if (event.type === "space.action.invoked") {
      if (isRecord(event.state)) {
        clearPendingSave();
        latestStateRef.current = event.state;
      }
      if (frameWindow) {
        frameWindow.postMessage(
          {
            type: "muse:space-action",
            spaceId: artifactId,
            action: event.action,
            input: event.input,
            result: event.result,
            state: event.state,
            caller: event.caller,
            invocationId: event.invocationId,
            invokedAt: event.invokedAt,
          },
          "*",
        );
      }
      return;
    }
    if (event.type === "space.state.updated") {
      if (!isRecord(event.state)) return;
      clearPendingSave();
      latestStateRef.current = event.state;
      if (frameWindow) {
        frameWindow.postMessage(
          {
            type: "muse:space-state-sync",
            spaceId: artifactId,
            state: event.state,
          },
          "*",
        );
      }
    }
  });

  return { initialState, latestStateRef, stateReady, saveStatus };
}
