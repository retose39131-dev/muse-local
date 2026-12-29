import {
  isSystemFileName,
  type SystemFileContentResponse,
  type SystemFileEntryDto,
} from "@muse/shared";
import { translateError } from "./i18n";

export interface DeleteSystemFileTarget {
  name: string;
  path: string;
  kind: "file" | "directory";
  isCore: boolean;
}

export type SystemFileNameValidation =
  | { ok: true; targetPath: string }
  | { ok: false; errorKey: string };

/** Sorts System File entries with directories first, then alphabetically by name. */
export function sortEntries(
  entries: SystemFileEntryDto[],
): SystemFileEntryDto[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** Maps raw Sandbox directory listing entries into System File table DTOs. */
export function mapSandboxEntriesToSystemFiles(
  folderPath: string,
  entries: Array<{ name: string; kind: string; size: number | null }>,
): SystemFileEntryDto[] {
  return entries.map((entry) => {
    const isDirectory = entry.kind === "directory";
    return {
      name: entry.name,
      path: folderPath === "." ? entry.name : `${folderPath}/${entry.name}`,
      kind: isDirectory ? "directory" : "file",
      size: isDirectory ? null : entry.size,
      updatedAt: null,
      description: isDirectory
        ? translateError("Sandbox workspace directory")
        : null,
      editable: !isDirectory,
      isCore: false,
    };
  });
}

/** Validates a new System File name within the given folder before creation. */
export function validateNewSystemFileName(
  fileName: string,
  folderPath: string,
  existingEntries: readonly SystemFileEntryDto[],
): SystemFileNameValidation {
  const trimmed = fileName.trim();
  if (!trimmed) {
    return { ok: false, errorKey: "File name is required" };
  }
  if (/[\\/]|\.\./.test(trimmed)) {
    return { ok: false, errorKey: "File names cannot contain path separators" };
  }
  if (isSystemFileName(trimmed)) {
    return {
      ok: false,
      errorKey: "Core System Files already exist and cannot be recreated",
    };
  }
  const targetPath = folderPath === "." ? trimmed : `${folderPath}/${trimmed}`;
  if (existingEntries.some((entry) => entry.path === targetPath)) {
    return { ok: false, errorKey: "A file with this name already exists" };
  }
  return { ok: true, targetPath };
}

/** Returns whether an opened System File document supports text editing. */
export function isEditableSystemFile(
  documentState: SystemFileContentResponse | null,
): boolean {
  return Boolean(
    documentState && !documentState.isBinary && documentState.editable,
  );
}

/** Returns whether a System File entry can be deleted from the Sandbox workspace. */
export function canDeleteSystemFileTarget(
  entry: DeleteSystemFileTarget,
): boolean {
  return !entry.isCore && entry.kind !== "directory";
}
