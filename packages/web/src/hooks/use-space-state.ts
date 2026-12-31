import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "../lib/api";
import { useRealtimeEvents } from "./use-realtime-events";

const SPACE_REALTIME_EVENTS = [
  "space.action.invoked",
  "space.state.updated",
] as const;

const MAX_SEEN_INVOCATIONS = 64;
const MAX_QUEUED_MESSAGES = 32;
const OWN_SAVE_SIGNATURE_TTL_MS = 5_000;
const MAX_OWN_SAVE_SIGNATURES = 32;

export type SpaceSaveStatus = "idle" | "saving" | "saved" | "error";

interface OwnSaveEntry {
  sig: string;
  expiresAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeValue);
  if (isRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeValue(value[key]);
    }
    return sorted;
  }
  return value;
}

function serializeState(state: Record<string, unknown>): string {
  try {
    return JSON.stringify(canonicalizeValue(state));
  } catch {
    return "";
  }
}

function rememberInvocation(seen: Set<string>, invocationId: string): boolean {
  if (!invocationId) return false;
  if (seen.has(invocationId)) {
    seen.delete(invocationId);
    seen.add(invocationId);
    return true;
  }
  seen.add(invocationId);
  if (seen.size > MAX_SEEN_INVOCATIONS) {
    const oldest = seen.values().next().value;
    if (oldest !== undefined) seen.delete(oldest);
  }
  return false;
}

function enqueueMessage(queue: unknown[], message: unknown): void {
  queue.push(message);
  if (queue.length > MAX_QUEUED_MESSAGES) {
    queue.shift();
  }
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
  const stateReadyRef = useRef(!enabled);
  const iframeReadyRef = useRef(false);
  const queuedMessagesRef = useRef<unknown[]>([]);
  const preReadyStateRef = useRef<Record<string, unknown> | null>(null);
  const preReadyTimestampRef = useRef<string | null>(null);
  const seenInvocationsRef = useRef<Set<string>>(new Set());
  const inFlightLocalSavesRef = useRef(0);
  const ownSaveSignaturesRef = useRef<OwnSaveEntry[]>([]);

  artifactIdRef.current = artifactId;

  const clearPendingSave = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingStateRef.current = null;
  };

  const pruneOwnSaveSignatures = (now: number) => {
    const entries = ownSaveSignaturesRef.current;
    if (entries.length === 0) return;
    ownSaveSignaturesRef.current = entries.filter((entry) => entry.expiresAt > now);
  };

  const recordOwnSaveSignature = (sig: string): OwnSaveEntry | null => {
    if (!sig) return null;
    const now = Date.now();
    pruneOwnSaveSignatures(now);
    const entry: OwnSaveEntry = { sig, expiresAt: now + OWN_SAVE_SIGNATURE_TTL_MS };
    ownSaveSignaturesRef.current.push(entry);
    if (ownSaveSignaturesRef.current.length > MAX_OWN_SAVE_SIGNATURES) {
      ownSaveSignaturesRef.current.shift();
    }
    return entry;
  };

  const removeOwnSaveEntry = (entry: OwnSaveEntry | null) => {
    if (!entry) return;
    const idx = ownSaveSignaturesRef.current.indexOf(entry);
    if (idx !== -1) ownSaveSignaturesRef.current.splice(idx, 1);
  };

  const consumeOwnSaveSignature = (sig: string): boolean => {
    if (!sig) return false;
    pruneOwnSaveSignatures(Date.now());
    const idx = ownSaveSignaturesRef.current.findIndex((entry) => entry.sig === sig);
    if (idx === -1) return false;
    ownSaveSignaturesRef.current.splice(idx, 1);
    return true;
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
    iframeReadyRef.current = false;
    queuedMessagesRef.current = [];
    preReadyStateRef.current = null;
    preReadyTimestampRef.current = null;
    seenInvocationsRef.current.clear();
    inFlightLocalSavesRef.current = 0;
    ownSaveSignaturesRef.current = [];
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
    const pendingSave = inFlightSaves.get(artifactId);
    Promise.resolve(pendingSave)
      .catch(() => undefined)
      .then(() => api.artifactState(artifactId))
      .then((res) => {
        if (cancelled) return;
        const fetched = isRecord(res.state) ? res.state : {};
        let next = fetched;
        if (preReadyStateRef.current !== null) {
          const preTs = preReadyTimestampRef.current
            ? Date.parse(preReadyTimestampRef.current)
            : Number.NaN;
          const fetchedTs = res.updatedAt ? Date.parse(res.updatedAt) : Number.NaN;
          if (
            !Number.isFinite(fetchedTs) ||
            !Number.isFinite(preTs) ||
            preTs >= fetchedTs
          ) {
            next = preReadyStateRef.current;
          }
          preReadyStateRef.current = null;
          preReadyTimestampRef.current = null;
        }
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
      const saveEntry = recordOwnSaveSignature(serializeState(nextState));
      inFlightLocalSavesRef.current += 1;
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
          removeOwnSaveEntry(saveEntry);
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
        if (artifactIdRef.current === targetId) {
          inFlightLocalSavesRef.current = Math.max(
            0,
            inFlightLocalSavesRef.current - 1,
          );
        }
        if (inFlightSaves.get(targetId) === req) {
          inFlightSaves.delete(targetId);
        }
      });
    };

    const onMessage = (event: MessageEvent) => {
      // Fail closed: reject messages unless sourced from the sandboxed Space iframe.
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;
      if (event.origin !== "null") return;
      const data: unknown = event.data;
      if (!isRecord(data) || data.spaceId !== artifactId) return;

      if (data.type === "muse:space-ready") {
        iframeReadyRef.current = true;
        if (queuedMessagesRef.current.length > 0) {
          const queued = queuedMessagesRef.current.splice(
            0,
            queuedMessagesRef.current.length,
          );
          for (const message of queued) {
            frameWindow.postMessage(message, "*");
          }
        }
        return;
      }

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
            const invocationId =
              typeof res.invocationId === "string" ? res.invocationId : "";
            const alreadySeen = rememberInvocation(
              seenInvocationsRef.current,
              invocationId,
            );
            if (!alreadySeen && isRecord(res.state)) {
              clearPendingSave();
              latestStateRef.current = res.state;
            }
            if (iframeRef.current?.contentWindow === frameWindow) {
              frameWindow.postMessage(
                {
                  type: "muse:space-action-result",
                  spaceId: artifactId,
                  requestId,
                  invocationId,
                  ok: res.ok,
                  result: res.result,
                  state: res.state,
                  error: res.error,
                  skipStateApply: alreadySeen,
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
    const canDeliver =
      stateReadyRef.current && iframeReadyRef.current && Boolean(frameWindow);

    if (event.type === "space.action.invoked") {
      const invocationId =
        typeof event.invocationId === "string" ? event.invocationId : "";
      const alreadySeen = rememberInvocation(
        seenInvocationsRef.current,
        invocationId,
      );
      if (!alreadySeen && isRecord(event.state)) {
        if (!stateReadyRef.current) {
          preReadyStateRef.current = event.state;
          preReadyTimestampRef.current =
            typeof event.invokedAt === "string" ? event.invokedAt : null;
        } else {
          clearPendingSave();
        }
        latestStateRef.current = event.state;
      }
      const message = {
        type: "muse:space-action",
        spaceId: artifactId,
        action: event.action,
        input: event.input,
        result: event.result,
        state: event.state,
        caller: event.caller,
        invocationId: event.invocationId,
        invokedAt: event.invokedAt,
        skipStateApply: alreadySeen,
      };
      if (canDeliver && frameWindow) {
        frameWindow.postMessage(message, "*");
      } else {
        enqueueMessage(queuedMessagesRef.current, message);
      }
      return;
    }

    if (event.type === "space.state.updated") {
      if (!isRecord(event.state)) return;
      const incomingSig = serializeState(event.state);
      if (consumeOwnSaveSignature(incomingSig)) {
        return;
      }
      if (
        stateReadyRef.current &&
        incomingSig !== "" &&
        incomingSig === serializeState(latestStateRef.current)
      ) {
        return;
      }
      if (!stateReadyRef.current) {
        preReadyStateRef.current = event.state;
        preReadyTimestampRef.current =
          typeof event.updatedAt === "string" ? event.updatedAt : null;
      } else if (
        pendingStateRef.current === null &&
        inFlightLocalSavesRef.current === 0
      ) {
        clearPendingSave();
      }
      latestStateRef.current = event.state;
      const message = {
        type: "muse:space-state-sync",
        spaceId: artifactId,
        state: event.state,
      };
      if (canDeliver && frameWindow) {
        frameWindow.postMessage(message, "*");
      } else {
        enqueueMessage(queuedMessagesRef.current, message);
      }
    }
  });

  return { initialState, latestStateRef, stateReady, saveStatus };
}
