import { readFile, writeFile } from "node:fs/promises";
import type { SandboxEditFileResult } from "@muse/shared";
import {
  createAbortError,
  isDirectoryError,
  isNotFoundError,
  requireRegularFile,
  resolveSafeWorkspacePath,
  SandboxWorkspaceError,
  statExisting,
} from "./workspace-paths.js";

export interface SandboxEditOptions {
  target: string;
  replacement: string;
  replaceAll?: boolean;
  signal?: AbortSignal;
}

export interface EditWorkspaceFileInput extends SandboxEditOptions {
  root: string;
  inputPath: string;
  maxWriteBytes: number;
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

export async function editWorkspaceFile(
  input: EditWorkspaceFileInput,
): Promise<SandboxEditFileResult> {
  const { root, inputPath, target, replacement, replaceAll, maxWriteBytes, signal } =
    input;
  if (signal?.aborted) throw createAbortError();
  if (typeof target !== "string" || target.length === 0) {
    throw new SandboxWorkspaceError(
      "INVALID_EDIT_TARGET",
      "Edit target must not be empty",
      400,
    );
  }
  if (typeof replacement !== "string") {
    throw new SandboxWorkspaceError(
      "INVALID_EDIT_REPLACEMENT",
      "Edit replacement must be a string",
      400,
    );
  }

  const { absolute, relative } = await resolveSafeWorkspacePath(root, inputPath);
  if (relative === ".") {
    throw new SandboxWorkspaceError(
      "INVALID_PATH",
      "Cannot edit the workspace root as a file",
      400,
    );
  }

  const info = await statExisting(absolute, `File "${relative}" was not found`);
  if (info.isDirectory()) {
    throw new SandboxWorkspaceError(
      "IS_DIRECTORY",
      `Cannot edit "${relative}" because it is a directory`,
      400,
    );
  }
  requireRegularFile(info, relative);

  if (info.size > maxWriteBytes) {
    throw new SandboxWorkspaceError(
      "FILE_TOO_LARGE",
      `File "${relative}" (${info.size} bytes) exceeds the ${maxWriteBytes}-byte edit limit`,
      413,
    );
  }

  if (signal?.aborted) throw createAbortError();
  const original = await readFile(absolute, { encoding: "utf8", signal });

  const parts = original.split(target);
  const matchCount = parts.length - 1;
  if (matchCount === 0) {
    throw new SandboxWorkspaceError(
      "EDIT_TARGET_NOT_FOUND",
      `Target text was not found in "${relative}"`,
      409,
    );
  }
  if (matchCount > 1 && replaceAll !== true) {
    throw new SandboxWorkspaceError(
      "EDIT_TARGET_AMBIGUOUS",
      `Target matched ${matchCount} times; provide more surrounding context or set replaceAll: true`,
      409,
    );
  }

  // split().join() avoids JavaScript String.prototype.replace special tokens ($&, $1, $$, $').
  const updated = parts.join(replacement);
  const bytes = Buffer.from(updated, "utf8");
  if (bytes.byteLength > maxWriteBytes) {
    throw new SandboxWorkspaceError(
      "FILE_TOO_LARGE",
      `Edited file content exceeds the ${maxWriteBytes}-byte write limit`,
      413,
    );
  }

  const firstChangedLine = countNewlines(parts[0]!) + 1;
  const trailingReplacement =
    replacement.endsWith("\n") && target.endsWith("\n")
      ? replacement.slice(0, -1)
      : replacement;
  const prefixThroughLastReplacement =
    parts.slice(0, -1).join(replacement) + trailingReplacement;
  const lastChangedLine = Math.max(
    firstChangedLine,
    countNewlines(prefixThroughLastReplacement) + 1,
  );

  if (signal?.aborted) throw createAbortError();
  try {
    await writeFile(absolute, bytes, { signal });
  } catch (error) {
    if (isDirectoryError(error)) {
      throw new SandboxWorkspaceError(
        "IS_DIRECTORY",
        `Cannot edit "${relative}" because it is a directory`,
        400,
      );
    }
    if (isNotFoundError(error)) {
      throw new SandboxWorkspaceError(
        "NOT_FOUND",
        `File "${relative}" was not found`,
        404,
      );
    }
    throw error;
  }

  return {
    path: relative,
    replacements: matchCount,
    bytesWritten: bytes.byteLength,
    firstChangedLine,
    lastChangedLine,
  };
}
