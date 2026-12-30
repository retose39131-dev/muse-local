import { isSystemFileName, type SystemFileEntryDto } from "@muse/shared";
import type { SandboxClientLike } from "../sandbox/client.js";

const DEFAULT_MAX_DEPTH = 4;
const DEFAULT_MAX_ENTRIES = 200;
const IGNORED_DIRECTORY_NAMES = new Set([".git", "node_modules", ".cache"]);

export interface RecursiveListOptions {
  maxDepth?: number;
  maxEntries?: number;
}

function joinPosixPath(parent: string, name: string): string {
  const cleanName = name.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (parent === "." || parent === "") return cleanName;
  return `${parent}/${cleanName}`;
}

export async function listRecursiveSandboxWorkspaceEntries(
  sandboxClient?: SandboxClientLike,
  options: RecursiveListOptions = {},
): Promise<SystemFileEntryDto[]> {
  if (!sandboxClient?.isConfigured()) return [];

  const maxDepth = Math.max(0, options.maxDepth ?? DEFAULT_MAX_DEPTH);
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
  const entries: SystemFileEntryDto[] = [];
  const visitedDirs = new Set<string>(["."]);
  const queue: Array<{ dirPath: string; depth: number }> = [
    { dirPath: ".", depth: 0 },
  ];

  while (queue.length > 0 && entries.length < maxEntries) {
    const current = queue.shift();
    if (!current) break;

    let listing;
    try {
      listing = await sandboxClient.listDirectory(current.dirPath);
    } catch {
      continue;
    }

    const sorted = [...listing.entries].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of sorted) {
      if (entries.length >= maxEntries) break;
      if (!entry.name || entry.name === "." || entry.name === "..") continue;
      if (IGNORED_DIRECTORY_NAMES.has(entry.name)) {
        continue;
      }
      if (
        current.dirPath === "." &&
        entry.kind === "file" &&
        isSystemFileName(entry.name)
      ) {
        continue;
      }

      const relPath = joinPosixPath(current.dirPath, entry.name);
      if (!relPath) continue;
      const isDirectory = entry.kind === "directory";
      entries.push({
        name: entry.name,
        path: relPath,
        kind: isDirectory ? "directory" : "file",
        size: isDirectory ? null : entry.size,
        updatedAt: null,
        description: isDirectory ? "Sandbox workspace directory" : null,
        editable: !isDirectory,
        isCore: false,
      });

      if (
        isDirectory &&
        current.depth < maxDepth &&
        !visitedDirs.has(relPath)
      ) {
        visitedDirs.add(relPath);
        queue.push({ dirPath: relPath, depth: current.depth + 1 });
      }
    }
  }

  return entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
}
