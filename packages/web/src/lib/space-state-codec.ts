const MAX_SEEN_INVOCATIONS = 64;
const MAX_QUEUED_MESSAGES = 32;
const OWN_SAVE_SIGNATURE_TTL_MS = 5_000;
const MAX_OWN_SAVE_SIGNATURES = 32;

export interface SpaceOwnSaveEntry {
  sig: string;
  expiresAt: number;
}

export interface SpacePreReadyState {
  state: Record<string, unknown> | null;
  timestamp: string | null;
}

export interface SpaceActionCallPayload {
  requestId: string;
  action: string;
  input: Record<string, unknown>;
}

export type SpaceIframeMessage =
  | { kind: "ready" }
  | { kind: "action-call"; call: SpaceActionCallPayload }
  | { kind: "state"; state: Record<string, unknown> };

export interface SpaceActionInvocationResponseLike {
  invocationId?: unknown;
  ok: boolean;
  result?: unknown;
  state?: unknown;
  error?: unknown;
}

export function isSpaceRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function canonicalizeSpaceState(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeSpaceState);
  if (isSpaceRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeSpaceState(value[key]);
    }
    return sorted;
  }
  return value;
}

export function serializeSpaceState(state: Record<string, unknown>): string {
  try {
    return JSON.stringify(canonicalizeSpaceState(state));
  } catch {
    return "";
  }
}

export function rememberSpaceInvocation(
  seen: Set<string>,
  invocationId: string,
): boolean {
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

export function enqueueSpaceMessage(queue: unknown[], message: unknown): void {
  queue.push(message);
  if (queue.length > MAX_QUEUED_MESSAGES) {
    queue.shift();
  }
}

function pruneOwnSaveEntries(entries: SpaceOwnSaveEntry[], now: number): void {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (!entry || entry.expiresAt <= now) {
      entries.splice(index, 1);
    }
  }
}

export function recordOwnSaveEntry(
  entries: SpaceOwnSaveEntry[],
  sig: string,
  now: number = Date.now(),
): SpaceOwnSaveEntry | null {
  if (!sig) return null;
  pruneOwnSaveEntries(entries, now);
  const entry: SpaceOwnSaveEntry = { sig, expiresAt: now + OWN_SAVE_SIGNATURE_TTL_MS };
  entries.push(entry);
  if (entries.length > MAX_OWN_SAVE_SIGNATURES) {
    entries.shift();
  }
  return entry;
}

export function removeOwnSaveEntry(
  entries: SpaceOwnSaveEntry[],
  entry: SpaceOwnSaveEntry | null,
): void {
  if (!entry) return;
  const idx = entries.indexOf(entry);
  if (idx !== -1) entries.splice(idx, 1);
}

export function consumeOwnSaveEntry(
  entries: SpaceOwnSaveEntry[],
  sig: string,
  now: number = Date.now(),
): boolean {
  if (!sig) return false;
  pruneOwnSaveEntries(entries, now);
  const idx = entries.findIndex((entry) => entry.sig === sig);
  if (idx === -1) return false;
  entries.splice(idx, 1);
  return true;
}

export function resetOwnSaveEntries(entries: SpaceOwnSaveEntry[]): void {
  entries.length = 0;
}

export function selectLoadedSpaceState(
  fetchedState: Record<string, unknown>,
  fetchedUpdatedAt: string | null | undefined,
  preReady: SpacePreReadyState,
): Record<string, unknown> {
  if (preReady.state === null) return fetchedState;
  const preTs = preReady.timestamp
    ? Date.parse(preReady.timestamp)
    : Number.NaN;
  const fetchedTs = fetchedUpdatedAt
    ? Date.parse(fetchedUpdatedAt)
    : Number.NaN;
  if (!Number.isFinite(fetchedTs) || !Number.isFinite(preTs) || preTs >= fetchedTs) {
    return preReady.state;
  }
  return fetchedState;
}

export function parseSpaceActionCall(
  data: Record<string, unknown>,
): SpaceActionCallPayload | null {
  if (
    typeof data.requestId !== "string" ||
    !data.requestId ||
    typeof data.action !== "string" ||
    !data.action
  ) {
    return null;
  }
  return {
    requestId: data.requestId,
    action: data.action,
    input: isSpaceRecord(data.input) ? data.input : {},
  };
}

export function parseSpaceIframeMessage(
  data: unknown,
  artifactId: string,
): SpaceIframeMessage | null {
  if (!isSpaceRecord(data) || data.spaceId !== artifactId) return null;
  if (data.type === "muse:space-ready") return { kind: "ready" };
  if (data.type === "muse:space-action-call") {
    const call = parseSpaceActionCall(data);
    return call ? { kind: "action-call", call } : null;
  }
  if (data.type !== "muse:space-state") return null;
  if (!isSpaceRecord(data.state)) return null;
  return { kind: "state", state: data.state };
}

export function recordSpaceActionInvocationResult(input: {
  spaceId: string;
  requestId: string;
  response: SpaceActionInvocationResponseLike;
  seenInvocations: Set<string>;
}): {
  invocationId: string;
  alreadySeen: boolean;
  nextState: Record<string, unknown> | null;
  message: Record<string, unknown>;
} {
  const invocationId =
    typeof input.response.invocationId === "string"
      ? input.response.invocationId
      : "";
  const alreadySeen = rememberSpaceInvocation(
    input.seenInvocations,
    invocationId,
  );
  const nextState =
    !alreadySeen && isSpaceRecord(input.response.state)
      ? input.response.state
      : null;
  const message = buildSpaceActionCallResultMessage({
    spaceId: input.spaceId,
    requestId: input.requestId,
    invocationId,
    ok: input.response.ok,
    result: input.response.result,
    state: input.response.state,
    error: input.response.error,
    skipStateApply: alreadySeen,
  });
  return { invocationId, alreadySeen, nextState, message };
}

export function buildSpaceActionCallResultMessage(input: {
  spaceId: string;
  requestId: string;
  invocationId: string;
  ok: boolean;
  result: unknown;
  state: unknown;
  error: unknown;
  skipStateApply: boolean;
}): Record<string, unknown> {
  return {
    type: "muse:space-action-result",
    spaceId: input.spaceId,
    requestId: input.requestId,
    invocationId: input.invocationId,
    ok: input.ok,
    result: input.result,
    state: input.state,
    error: input.error,
    skipStateApply: input.skipStateApply,
  };
}

export function buildSpaceActionCallErrorMessage(
  spaceId: string,
  requestId: string,
  error: string,
): Record<string, unknown> {
  return {
    type: "muse:space-action-result",
    spaceId,
    requestId,
    ok: false,
    error,
  };
}

export function buildSpaceActionInvokedMessage(
  spaceId: string,
  event: Record<string, unknown>,
  skipStateApply: boolean,
): Record<string, unknown> {
  return {
    type: "muse:space-action",
    spaceId,
    action: event.action,
    input: event.input,
    result: event.result,
    state: event.state,
    caller: event.caller,
    invocationId: event.invocationId,
    invokedAt: event.invokedAt,
    skipStateApply,
  };
}

export function buildSpaceStateSyncMessage(
  spaceId: string,
  state: Record<string, unknown>,
): Record<string, unknown> {
  return { type: "muse:space-state-sync", spaceId, state };
}
