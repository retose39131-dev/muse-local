import { eq } from "drizzle-orm";
import {
  BROWSER_VNC_PATH,
  type BrowserAvailability,
  type BrowserStateDto,
  type SandboxBrowserClearCookiesResult,
  type SandboxBrowserStateResult,
  type SandboxBrowserThumbnailResult,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";

export interface BrowserSessionServiceOptions {
  db: MuseDatabase;
  sandbox: SandboxClientLike;
  realtime?: RealtimeHub;
  sandboxVncUrl?: string | null;
  vncPort?: number;
  clock?: () => Date;
}

const UNAVAILABLE_STATE: BrowserStateDto = {
  available: false,
  availability: "browser_error",
  activeRunId: null,
  activeThreadId: null,
  url: "",
  title: "",
  takeoverLocked: false,
  takeoverThreadId: null,
  takeoverRunId: null,
  tabs: [],
  vncPath: BROWSER_VNC_PATH,
};

function unavailableState(
  availability: BrowserAvailability,
  detail: string,
): BrowserStateDto {
  return { ...UNAVAILABLE_STATE, availability, detail };
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class BrowserSessionService {
  private readonly db: MuseDatabase;
  private readonly sandbox: SandboxClientLike;
  private readonly realtime: RealtimeHub | undefined;
  private readonly explicitVncUrl: string | null | undefined;
  private readonly vncPort: number;
  private takeoverThreadId: string | null = null;
  private takeoverRunId: string | null = null;

  constructor(options: BrowserSessionServiceOptions) {
    this.db = options.db;
    this.sandbox = options.sandbox;
    this.realtime = options.realtime;
    this.explicitVncUrl = options.sandboxVncUrl;
    this.vncPort = options.vncPort ?? 6080;
  }

  hasBrowser(): boolean {
    return (
      typeof this.sandbox.browserState === "function" &&
      typeof this.sandbox.browserNavigate === "function" &&
      typeof this.sandbox.browserTakeoverLock === "function" &&
      typeof this.sandbox.browserTakeoverRelease === "function"
    );
  }

  private runMeta(
    runId: string | null,
  ): { threadId: string; createdAt: number } | null {
    if (!runId) return null;
    const row = this.db
      .select({ threadId: runs.threadId, createdAt: runs.createdAt })
      .from(runs)
      .where(eq(runs.id, runId))
      .get();
    return row ?? null;
  }

  private threadForRun(runId: string | null): string | null {
    return this.runMeta(runId)?.threadId ?? null;
  }

  private enrich(
    raw: SandboxBrowserStateResult,
    availability: BrowserAvailability,
    threadId?: string,
  ): BrowserStateDto {
    const annotatedTabs = (raw.tabs ?? []).map((tab, order) => {
      const meta = this.runMeta(tab.runId);
      return {
        runId: tab.runId,
        threadId: meta?.threadId ?? null,
        url: tab.url,
        title: tab.title,
        createdAt: meta?.createdAt ?? 0,
        order,
      };
    });
    const sortChronological = (tabs: typeof annotatedTabs) =>
      [...tabs].sort(
        (a, b) =>
          a.createdAt - b.createdAt ||
          (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0) ||
          a.order - b.order,
      );
    const mapTabDto = ({
      runId,
      threadId: tabThreadId,
      url,
      title,
    }: (typeof annotatedTabs)[number]) => ({
      runId,
      threadId: tabThreadId,
      url,
      title,
    });
    const toDto = (tabs: typeof annotatedTabs) =>
      sortChronological(tabs).map(mapTabDto);
    const activeThreadId = this.threadForRun(raw.activeRunId);
    const fallbackTakeoverRunId =
      this.takeoverThreadId === null || activeThreadId === this.takeoverThreadId
        ? raw.activeRunId
        : null;
    const takeoverRunId = raw.takeoverLocked
      ? (this.takeoverRunId ?? fallbackTakeoverRunId)
      : null;
    const takeoverThreadId = raw.takeoverLocked
      ? (this.takeoverThreadId ??
        (takeoverRunId ? this.threadForRun(takeoverRunId) : null) ??
        activeThreadId)
      : null;

    if (threadId) {
      const orderedMatchingTabs = sortChronological(
        annotatedTabs.filter((tab) => tab.threadId === threadId),
      );
      const takeoverForThread =
        raw.takeoverLocked &&
        (takeoverThreadId === threadId ||
          (takeoverThreadId === null && orderedMatchingTabs.length > 0));
      const takeoverRunThread = takeoverRunId
        ? this.threadForRun(takeoverRunId)
        : null;
      const scopedTakeoverRunId =
        takeoverForThread &&
        takeoverRunId &&
        (takeoverRunThread === threadId || takeoverRunThread === null)
          ? takeoverRunId
          : null;
      const scopedTakeoverThreadId = takeoverForThread
        ? takeoverThreadId
        : null;
      const latestTab =
        (scopedTakeoverRunId
          ? orderedMatchingTabs.find((tab) => tab.runId === scopedTakeoverRunId)
          : undefined) ??
        orderedMatchingTabs[orderedMatchingTabs.length - 1] ??
        null;
      const activeMatchesThread = activeThreadId === threadId;
      return {
        available: raw.available,
        availability,
        activeRunId: activeMatchesThread
          ? raw.activeRunId
          : (latestTab?.runId ?? null),
        activeThreadId: activeMatchesThread
          ? activeThreadId
          : latestTab
            ? threadId
            : null,
        url: activeMatchesThread ? raw.url : (latestTab?.url ?? ""),
        title: activeMatchesThread ? raw.title : (latestTab?.title ?? ""),
        takeoverLocked: takeoverForThread,
        takeoverThreadId: scopedTakeoverThreadId,
        takeoverRunId: scopedTakeoverRunId,
        tabs: orderedMatchingTabs.map(mapTabDto),
        vncPath: BROWSER_VNC_PATH,
        ...(raw.available
          ? {}
          : { detail: "Sandbox browser is not available right now." }),
      };
    }

    return {
      available: raw.available,
      availability,
      activeRunId: raw.activeRunId,
      activeThreadId,
      url: raw.url,
      title: raw.title,
      takeoverLocked: raw.takeoverLocked,
      takeoverThreadId,
      takeoverRunId,
      tabs: toDto(annotatedTabs),
      vncPath: BROWSER_VNC_PATH,
      ...(raw.available
        ? {}
        : { detail: "Sandbox browser is not available right now." }),
    };
  }

  async getState(threadId?: string): Promise<BrowserStateDto> {
    const scopedThreadId = threadId?.trim() || undefined;
    try {
      if (typeof this.sandbox.browserState !== "function") {
        return unavailableState(
          "browser_unsupported",
          "This Sandbox does not expose browser capabilities.",
        );
      }
      if (typeof this.sandbox.isConfigured === "function") {
        let configured = false;
        try {
          configured = this.sandbox.isConfigured();
        } catch (error) {
          return unavailableState(
            "sandbox_not_configured",
            `Unable to resolve the Sandbox URL: ${errorDetail(error)}`,
          );
        }
        if (!configured) {
          return unavailableState(
            "sandbox_not_configured",
            "Sandbox URL is not configured. Start the Sandbox or set MUSE_SANDBOX_URL.",
          );
        }
      }
      let raw: SandboxBrowserStateResult;
      try {
        raw = await this.sandbox.browserState();
      } catch (error) {
        return unavailableState("sandbox_unreachable", errorDetail(error));
      }
      if (!raw.available) {
        return this.enrich(raw, "browser_error", scopedThreadId);
      }
      return this.enrich(raw, "ready", scopedThreadId);
    } catch (error) {
      return unavailableState("browser_error", errorDetail(error));
    }
  }

  async broadcastState(threadIdHint?: string | null): Promise<BrowserStateDto> {
    const state = await this.getState();
    this.realtime?.broadcast({
      type: "browser.updated",
      threadId: state.activeThreadId ?? threadIdHint ?? state.takeoverThreadId,
      browser: state,
    });
    return state;
  }

  noteTakeover(threadId: string | null, runId: string | null): void {
    this.takeoverThreadId = threadId;
    this.takeoverRunId = runId;
  }

  clearTakeover(): void {
    this.takeoverThreadId = null;
    this.takeoverRunId = null;
  }

  vncUpstreamUrl(): string | null {
    if (this.explicitVncUrl !== undefined) {
      return this.explicitVncUrl;
    }
    if (typeof this.sandbox.isConfigured === "function") {
      try {
        if (!this.sandbox.isConfigured()) return null;
      } catch {
        return null;
      }
    }
    if (typeof this.sandbox.vncUrl === "function") {
      return this.sandbox.vncUrl(this.vncPort);
    }
    return null;
  }

  async clearCookies(): Promise<SandboxBrowserClearCookiesResult> {
    if (typeof this.sandbox.browserClearCookies !== "function") {
      throw new Error("Sandbox browser cookie clearing is not available");
    }
    const result = await this.sandbox.browserClearCookies();
    await this.broadcastState();
    return result;
  }

  async thumbnail(runId?: string): Promise<SandboxBrowserThumbnailResult> {
    if (typeof this.sandbox.browserThumbnail !== "function") {
      throw new Error("Sandbox browser thumbnail capture is not available");
    }
    return this.sandbox.browserThumbnail(runId ? { runId } : {});
  }

  async lockTakeover() {
    if (typeof this.sandbox.browserTakeoverLock !== "function") {
      throw new Error("Sandbox browser control is not available");
    }
    return this.sandbox.browserTakeoverLock();
  }

  async releaseTakeover() {
    if (typeof this.sandbox.browserTakeoverRelease !== "function") {
      throw new Error("Sandbox browser control is not available");
    }
    return this.sandbox.browserTakeoverRelease();
  }
}
