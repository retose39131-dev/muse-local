import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { AppError } from "../errors.js";
import {
  ALLOWED_SPACE_TOOL_NAMES,
  SpaceActionExecutionError,
} from "./space-action-contract.js";

export function getIsolatedActionCwd(): string {
  const dir = path.join(os.tmpdir(), `muse-space-action-cwd-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function formatErrorWithCode(error: unknown): { code: string; message: string } {
  if (error instanceof SpaceActionExecutionError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof AppError) {
    return { code: error.code, message: `${error.code}: ${error.message}` };
  }
  if (error instanceof Error) {
    const rawCode =
      "code" in error && typeof error.code === "string"
        ? error.code
        : "SPACE_ACTION_ERROR";
    const msg = error.message || error.name || "Space action failed";
    return {
      code: rawCode,
      message: msg.includes(rawCode) ? msg : `${rawCode}: ${msg}`,
    };
  }
  return { code: "SPACE_ACTION_ERROR", message: String(error) };
}

export function isAllowedSpaceTool(
  toolName: string,
  extraAllowedTools?: readonly string[],
): boolean {
  const normalized = toolName.trim().toLowerCase();
  if (!normalized) return false;
  if (ALLOWED_SPACE_TOOL_NAMES.has(normalized)) return true;
  if (
    extraAllowedTools?.some((name) => name.trim().toLowerCase() === normalized)
  ) {
    return true;
  }
  return false;
}
