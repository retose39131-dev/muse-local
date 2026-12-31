import {
  MAX_CONCURRENT_ACTIONS_GLOBAL,
  MAX_CONCURRENT_ACTIONS_PER_SPACE,
  SpaceActionExecutionError,
} from "./space-action-contract.js";

interface ConcurrencyWaiter {
  spaceId: string;
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

class SpaceActionConcurrencyGate {
  private globalActive = 0;
  private readonly perSpaceActive = new Map<string, number>();
  private readonly waiters: ConcurrencyWaiter[] = [];

  private canAcquire(spaceId: string): boolean {
    if (this.globalActive >= MAX_CONCURRENT_ACTIONS_GLOBAL) return false;
    return (this.perSpaceActive.get(spaceId) ?? 0) < MAX_CONCURRENT_ACTIONS_PER_SPACE;
  }

  private grant(spaceId: string): () => void {
    this.globalActive += 1;
    this.perSpaceActive.set(spaceId, (this.perSpaceActive.get(spaceId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.globalActive = Math.max(0, this.globalActive - 1);
      const nextCount = (this.perSpaceActive.get(spaceId) ?? 1) - 1;
      if (nextCount <= 0) {
        this.perSpaceActive.delete(spaceId);
      } else {
        this.perSpaceActive.set(spaceId, nextCount);
      }
      this.drainWaiters();
    };
  }

  private drainWaiters(): void {
    for (let i = 0; i < this.waiters.length; ) {
      const waiter = this.waiters[i]!;
      if (!this.canAcquire(waiter.spaceId)) {
        i += 1;
        continue;
      }
      this.waiters.splice(i, 1);
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener("abort", waiter.onAbort);
      }
      waiter.resolve(this.grant(waiter.spaceId));
    }
  }

  acquire(spaceId: string, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      return Promise.reject(
        new SpaceActionExecutionError(
          "SPACE_ACTION_ABORTED",
          "SPACE_ACTION_ABORTED: Space action was aborted",
        ),
      );
    }
    if (this.canAcquire(spaceId)) {
      return Promise.resolve(this.grant(spaceId));
    }
    return new Promise<() => void>((resolve, reject) => {
      const waiter: ConcurrencyWaiter = { spaceId, resolve, reject, signal };
      if (signal) {
        const onAbort = () => {
          const idx = this.waiters.indexOf(waiter);
          if (idx !== -1) this.waiters.splice(idx, 1);
          reject(
            new SpaceActionExecutionError(
              "SPACE_ACTION_ABORTED",
              "SPACE_ACTION_ABORTED: Space action was aborted",
            ),
          );
        };
        waiter.onAbort = onAbort;
        signal.addEventListener("abort", onAbort, { once: true });
      }
      this.waiters.push(waiter);
    });
  }
}

const concurrencyGate = new SpaceActionConcurrencyGate();

export function acquireSpaceActionSlot(
  spaceId: string,
  signal?: AbortSignal,
): Promise<() => void> {
  return concurrencyGate.acquire(spaceId, signal);
}
