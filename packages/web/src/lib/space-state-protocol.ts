import {
  buildSpaceActionInvokedMessage as buildSpaceActionInvokedMessageImpl,
  buildSpaceStateSyncMessage as buildSpaceStateSyncMessageImpl,
  canonicalizeSpaceState as canonicalizeSpaceStateImpl,
  consumeOwnSaveEntry as consumeOwnSaveEntryImpl,
  enqueueSpaceMessage as enqueueSpaceMessageImpl,
  isSpaceRecord as isSpaceRecordImpl,
  rememberSpaceInvocation as rememberSpaceInvocationImpl,
  serializeSpaceState as serializeSpaceStateImpl,
  type SpaceOwnSaveEntry as OwnSaveEntry,
} from "./space-state-codec";

export type {
  SpaceActionCallPayload,
  SpaceActionInvocationResponseLike,
  SpaceIframeMessage,
  SpaceOwnSaveEntry,
  SpacePreReadyState,
} from "./space-state-codec";
export {
  buildSpaceActionCallErrorMessage,
  buildSpaceActionCallResultMessage,
  buildSpaceActionInvokedMessage,
  buildSpaceStateSyncMessage,
  consumeOwnSaveEntry,
  isSpaceRecord,
  parseSpaceActionCall,
  parseSpaceIframeMessage,
  recordOwnSaveEntry,
  recordSpaceActionInvocationResult,
  rememberSpaceInvocation,
  removeOwnSaveEntry,
  resetOwnSaveEntries,
  selectLoadedSpaceState,
} from "./space-state-codec";

export const canonicalizeSpaceState = canonicalizeSpaceStateImpl;
export const serializeSpaceState = serializeSpaceStateImpl;
export const enqueueSpaceMessage = enqueueSpaceMessageImpl;

export interface SpaceRealtimeEventPlan {
  clearPendingSave: boolean;
  storePreReady: boolean;
  preReadyState: Record<string, unknown> | null;
  preReadyTimestamp: string | null;
  latestState: Record<string, unknown> | null;
  message: Record<string, unknown> | null;
}

export interface SpaceStateSyncEvaluation {
  skip: boolean;
  storePreReady: boolean;
  clearPendingSave: boolean;
}

export function evaluateSpaceStateSync(input: {
  state: Record<string, unknown>;
  updatedAt: unknown;
  stateReady: boolean;
  latestState: Record<string, unknown>;
  hasPendingSave: boolean;
  inFlightLocalSaves: number;
  ownSaveEntries: OwnSaveEntry[];
}): SpaceStateSyncEvaluation {
  const incomingSig = serializeSpaceStateImpl(input.state);
  if (consumeOwnSaveEntryImpl(input.ownSaveEntries, incomingSig)) {
    return { skip: true, storePreReady: false, clearPendingSave: false };
  }
  if (
    input.stateReady &&
    incomingSig !== "" &&
    incomingSig === serializeSpaceStateImpl(input.latestState)
  ) {
    return { skip: true, storePreReady: false, clearPendingSave: false };
  }
  if (!input.stateReady) {
    return { skip: false, storePreReady: true, clearPendingSave: false };
  }
  return {
    skip: false,
    storePreReady: false,
    clearPendingSave:
      input.hasPendingSave === false && input.inFlightLocalSaves === 0,
  };
}

export function planSpaceRealtimeEvent(input: {
  artifactId: string;
  event: Record<string, unknown>;
  stateReady: boolean;
  latestState: Record<string, unknown>;
  hasPendingSave: boolean;
  inFlightLocalSaves: number;
  ownSaveEntries: OwnSaveEntry[];
  seenInvocations: Set<string>;
}): SpaceRealtimeEventPlan | null {
  const { event } = input;
  if (event.type === "space.action.invoked") {
    const invocationId =
      typeof event.invocationId === "string" ? event.invocationId : "";
    const alreadySeen = rememberSpaceInvocationImpl(
      input.seenInvocations,
      invocationId,
    );
    let storePreReady = false;
    let preReadyState: Record<string, unknown> | null = null;
    let preReadyTimestamp: string | null = null;
    let clearPendingSave = false;
    let latestState: Record<string, unknown> | null = null;
    if (!alreadySeen && isSpaceRecordImpl(event.state)) {
      if (!input.stateReady) {
        storePreReady = true;
        preReadyState = event.state;
        preReadyTimestamp =
          typeof event.invokedAt === "string" ? event.invokedAt : null;
      } else {
        clearPendingSave = true;
      }
      latestState = event.state;
    }
    return {
      clearPendingSave,
      storePreReady,
      preReadyState,
      preReadyTimestamp,
      latestState,
      message: buildSpaceActionInvokedMessageImpl(
        input.artifactId,
        event,
        alreadySeen,
      ),
    };
  }
  if (event.type === "space.state.updated") {
    if (!isSpaceRecordImpl(event.state)) return null;
    const evaluation = evaluateSpaceStateSync({
      state: event.state,
      updatedAt: event.updatedAt,
      stateReady: input.stateReady,
      latestState: input.latestState,
      hasPendingSave: input.hasPendingSave,
      inFlightLocalSaves: input.inFlightLocalSaves,
      ownSaveEntries: input.ownSaveEntries,
    });
    if (evaluation.skip) return null;
    return {
      clearPendingSave: evaluation.clearPendingSave,
      storePreReady: evaluation.storePreReady,
      preReadyState: evaluation.storePreReady ? event.state : null,
      preReadyTimestamp:
        evaluation.storePreReady && typeof event.updatedAt === "string"
          ? event.updatedAt
          : null,
      latestState: event.state,
      message: buildSpaceStateSyncMessageImpl(input.artifactId, event.state),
    };
  }
  return null;
}

const inFlightSaves = new Map<string, Promise<unknown>>();

export function waitForInFlightSpaceSave(
  artifactId: string,
): Promise<unknown> | undefined {
  return inFlightSaves.get(artifactId);
}

export function trackInFlightSpaceSave(
  artifactId: string,
  pending: Promise<unknown>,
  onSettled?: () => void,
): void {
  inFlightSaves.set(artifactId, pending);
  void pending.finally(() => {
    onSettled?.();
    if (inFlightSaves.get(artifactId) === pending) {
      inFlightSaves.delete(artifactId);
    }
  });
}

export function flushSpaceStateKeepalive(
  artifactId: string,
  state: Record<string, unknown>,
): void {
  const pending = fetch(
    `/api/artifacts/${encodeURIComponent(artifactId)}/state`,
    {
      method: "PUT",
      credentials: "same-origin",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state }),
    },
  ).catch(() => undefined);
  trackInFlightSpaceSave(artifactId, pending);
}
