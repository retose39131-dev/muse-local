export const SAFE_ARTIFACT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export const DEFAULT_MAX_OPEN_SPACE_DBS = 16;
export const DEFAULT_MAX_SPACE_DB_BYTES = 16 * 1024 * 1024;
export const DEFAULT_MAX_SPACE_DB_ROWS = 500;
export const DEFAULT_SPACE_DB_QUERY_TIMEOUT_MS = 1_500;

export const MAX_SERIALIZED_RESULT_BYTES = 4 * 1024 * 1024;

export const FORBIDDEN_SPACE_VDBE_OPCODES: ReadonlySet<string> = new Set([
  "Attach",
  "VOpen",
  "VCreate",
]);

export interface SpaceDbManagerOptions {
  maxOpenHandles?: number;
  maxDbBytes?: number;
  maxRows?: number;
  queryTimeoutMs?: number;
}

export interface SpaceDbRunResult {
  changes: number;
  lastInsertRowid: number | string;
}

export interface SpaceDbPoolLimits {
  maxOpenHandles: number;
  maxDbBytes: number;
  maxRows: number;
  queryTimeoutMs: number;
}
