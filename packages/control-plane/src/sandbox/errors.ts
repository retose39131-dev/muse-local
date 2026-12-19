import { AppError } from "../errors.js";
import { SandboxRpcError } from "./client.js";

/**
 * Converts Sandbox RPC failures into HTTP-facing Control Plane errors.
 * Shared by Artifact and Attachment services so both expose the same status
 * mapping for missing, forbidden and unavailable Sandbox operations.
 */
export function mapSandboxError(error: unknown): AppError {
  if (error instanceof SandboxRpcError) {
    const status =
      error.status === 400 ||
      error.status === 403 ||
      error.status === 404 ||
      error.status === 413
        ? error.status
        : 503;
    return new AppError(status, error.code, error.message);
  }
  if (error instanceof AppError) return error;
  return new AppError(
    503,
    "SANDBOX_UNAVAILABLE",
    error instanceof Error ? error.message : String(error),
  );
}
