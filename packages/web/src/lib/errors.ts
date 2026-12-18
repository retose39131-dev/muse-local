import { ApiError } from "./api";
import { translateError } from "./i18n";

export function errorMessage(
  error: unknown,
  fallback = "Something went wrong",
): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError(fallback);
}
