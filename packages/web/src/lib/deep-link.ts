import type { ViewId, WorkspaceViewId } from "./navigation";

const WORKSPACE_VIEWS: readonly WorkspaceViewId[] = [
  "library",
  "routines",
  "connectors",
  "memory",
  "sentinel",
  "usage",
  "settings",
];

export interface DeepLinkTarget {
  threadId: string | null;
  view: ViewId | null;
  approvalId: string | null;
  runId: string | null;
  file: string | null;
}

function isWorkspaceView(value: string): value is WorkspaceViewId {
  return (WORKSPACE_VIEWS as readonly string[]).includes(value);
}

export function normalizeSystemFilePath(
  raw: string | null | undefined,
): string {
  return (raw ?? "").trim().replace(/^\/+/, "");
}

/**
 * Parses notification deep links such as
 * `/threads/main?run=<id>&approval=<id>` or `/sentinel?approval=<id>`.
 */
export function parseDeepLink(
  raw: string,
  base = typeof window !== "undefined" ? window.location.origin : "http://localhost",
): DeepLinkTarget {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return {
      threadId: null,
      view: null,
      approvalId: null,
      runId: null,
      file: null,
    };
  }
  const params = url.searchParams;
  const approvalId = params.get("approval");
  const runId = params.get("run");
  const file = normalizeSystemFilePath(params.get("file")) || null;
  let threadId: string | null = null;
  let view: ViewId | null = null;

  const pathThread = url.pathname.match(/^\/threads\/([^/]+)\/?$/);
  if (pathThread?.[1]) {
    try {
      threadId = decodeURIComponent(pathThread[1]);
    } catch {
      threadId = pathThread[1];
    }
  }
  if (!threadId && params.get("thread")) {
    threadId = params.get("thread");
  }

  const pathView = url.pathname.replace(/^\/+|\/+$/g, "");
  if (isWorkspaceView(pathView)) {
    view = pathView;
  } else if (params.get("view") && isWorkspaceView(params.get("view")!)) {
    view = params.get("view") as WorkspaceViewId;
  }

  if (threadId) {
    view = "main";
  } else if (!view && approvalId) {
    view = "sentinel";
  }

  return { threadId, view, approvalId, runId, file };
}
