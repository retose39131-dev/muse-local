import { SYSTEM_FILE_NAMES } from "@muse/shared";

const CORE_SYSTEM_FILE_SET = new Set(
  SYSTEM_FILE_NAMES.map((name) => name.toLowerCase()),
);
const EXCLUDED_SANDBOX_SYSTEM_FILE_ROOTS = new Set([
  "artifacts",
  "spaces",
  "hooks",
]);

export function normalizeWorkspaceFilePath(filePath: string): string {
  return filePath
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/|\/)+/, "");
}

export function isCoreSystemFilePath(filePath: string): boolean {
  const normalized = normalizeWorkspaceFilePath(filePath);
  if (!normalized) return true;
  const base = normalized.split("/").pop() ?? normalized;
  return (
    CORE_SYSTEM_FILE_SET.has(normalized.toLowerCase()) ||
    CORE_SYSTEM_FILE_SET.has(base.toLowerCase())
  );
}

export function isEligibleSandboxSystemFilePath(filePath: string): boolean {
  const normalized = normalizeWorkspaceFilePath(filePath);
  if (!normalized || isCoreSystemFilePath(normalized)) return false;
  const segments = normalized.split("/");
  if (
    segments.some(
      (segment) =>
        !segment || segment === "." || segment === ".." || segment.startsWith("."),
    )
  ) {
    return false;
  }
  if (EXCLUDED_SANDBOX_SYSTEM_FILE_ROOTS.has(segments[0]!.toLowerCase())) {
    return false;
  }
  const lower = normalized.toLowerCase();
  return lower.endsWith(".md") || lower.endsWith(".txt");
}

export function baseName(filePath: string): string {
  return filePath.replace(/\\/g, "/").split("/").pop() || filePath;
}
