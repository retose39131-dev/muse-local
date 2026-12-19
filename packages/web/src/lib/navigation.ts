export type WorkspaceViewId =
  | "library"
  | "routines"
  | "connectors"
  | "memory"
  | "sentinel"
  | "usage"
  | "settings";

export type ViewId = "main" | "feed" | "ideas" | "goals" | WorkspaceViewId;
