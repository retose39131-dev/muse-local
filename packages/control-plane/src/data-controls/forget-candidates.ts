import { asc, desc } from "drizzle-orm";
import {
  MAIN_THREAD_ID,
  type ForgetDomain,
  type ForgetTargetItem,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  artifacts,
  eventHooks,
  feedPosts,
  goals,
  ideas,
  memories,
  messages,
  routines,
  systemFiles,
  threadContextState,
  threads,
} from "../db/schema.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import {
  baseName,
  isCoreSystemFilePath,
  isEligibleSandboxSystemFilePath,
  normalizeWorkspaceFilePath,
} from "./forget-paths.js";

export const DEFAULT_MAX_PER_DOMAIN = 50;
export const MAX_PER_DOMAIN_LIMIT = 100;
const MAX_SNIPPET_LENGTH = 160;
const MAX_SANDBOX_SYSTEM_FILES_SCAN = 200;

type Candidate = {
  id: string;
  label: string;
  snippetSource: string;
  fields: ReadonlyArray<string | null | undefined>;
};

function matchesAny(
  needle: string,
  fields: ReadonlyArray<string | null | undefined>,
): boolean {
  return fields.some(
    (field) => Boolean(field && field.toLowerCase().includes(needle)),
  );
}

function buildSnippet(raw: string, needle: string): string {
  const compact = raw.replace(/\s+/g, " ").trim();
  if (compact.length <= MAX_SNIPPET_LENGTH) return compact;
  const idx = compact.toLowerCase().indexOf(needle);
  if (idx === -1) return `${compact.slice(0, MAX_SNIPPET_LENGTH - 1)}…`;
  const start = Math.max(0, idx - 40);
  const end = Math.min(compact.length, start + MAX_SNIPPET_LENGTH);
  return `${start > 0 ? "…" : ""}${compact.slice(start, end).trim()}${end < compact.length ? "…" : ""}`;
}

function collectMatches<T>(
  rows: readonly T[],
  domain: ForgetDomain,
  needle: string,
  maxPerDomain: number,
  match: (row: T) => Candidate | null,
): ForgetTargetItem[] {
  const hits: ForgetTargetItem[] = [];
  for (const row of rows) {
    if (hits.length >= maxPerDomain) break;
    const candidate = match(row);
    if (!candidate || !matchesAny(needle, candidate.fields)) continue;
    hits.push({
      domain,
      id: candidate.id,
      label: candidate.label,
      snippet: buildSnippet(candidate.snippetSource, needle),
    });
  }
  return hits;
}

async function scanSandboxSystemFiles(
  sandboxClient: SandboxClientLike | undefined,
  needle: string,
  maxRemaining: number,
  seenLowerPaths: ReadonlySet<string>,
): Promise<ForgetTargetItem[]> {
  if (
    maxRemaining <= 0 ||
    !sandboxClient?.isConfigured() ||
    !sandboxClient.glob
  ) {
    return [];
  }

  const candidates: string[] = [];
  const seenCandidates = new Set<string>(seenLowerPaths);
  for (const pattern of ["**/*.md", "**/*.txt"] as const) {
    try {
      const result = await sandboxClient.glob(pattern);
      for (const rawPath of result.matches) {
        const normalized = normalizeWorkspaceFilePath(rawPath);
        const lower = normalized.toLowerCase();
        if (
          seenCandidates.has(lower) ||
          !isEligibleSandboxSystemFilePath(normalized)
        ) {
          continue;
        }
        seenCandidates.add(lower);
        candidates.push(normalized);
      }
    } catch {
      // Best-effort scan when Sandbox is temporarily unreachable.
    }
  }
  candidates.sort();

  const hits: ForgetTargetItem[] = [];
  let scanned = 0;
  for (const filePath of candidates) {
    if (scanned >= MAX_SANDBOX_SYSTEM_FILES_SCAN || hits.length >= maxRemaining) {
      break;
    }
    scanned += 1;
    let content = "";
    try {
      const read = await sandboxClient.readFile(filePath);
      content = read.content;
    } catch {
      continue;
    }
    const name = baseName(filePath);
    if (!matchesAny(needle, [filePath, name, content])) continue;
    hits.push({
      domain: "system_files",
      id: filePath,
      label: name,
      snippet: buildSnippet(content || filePath, needle),
    });
  }
  return hits;
}

export interface ForgetCandidateDeps {
  db: MuseDatabase;
  sandboxClient?: SandboxClientLike;
}

export async function scanForgetDomain(
  deps: ForgetCandidateDeps,
  domain: ForgetDomain,
  needle: string,
  maxPerDomain: number,
): Promise<ForgetTargetItem[]> {
  const { db } = deps;
  switch (domain) {
    case "memories":
      return collectMatches(
        db
          .select()
          .from(memories)
          .orderBy(desc(memories.updatedAt), desc(memories.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => ({
          id: String(row.id),
          label: `Memory #${row.id} (${row.category})`,
          snippetSource: row.content,
          fields: [row.content],
        }),
      );
    case "threads": {
      const summaries = new Map(
        db
          .select({
            id: threadContextState.threadId,
            summary: threadContextState.summary,
          })
          .from(threadContextState)
          .all()
          .map((row) => [row.id, row.summary] as const),
      );
      return collectMatches(
        db
          .select()
          .from(threads)
          .orderBy(desc(threads.updatedAt), asc(threads.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => {
          if (row.id === MAIN_THREAD_ID || row.kind !== "side") return null;
          const summary = summaries.get(row.id) ?? null;
          const label = row.title?.trim() || "Side Chat";
          return {
            id: row.id,
            label,
            snippetSource: summary || label,
            fields: [row.title, summary],
          };
        },
      );
    }
    case "messages":
      return collectMatches(
        db
          .select()
          .from(messages)
          .orderBy(desc(messages.createdAt), desc(messages.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) =>
          row.status === "streaming"
            ? null
            : {
                id: String(row.id),
                label: `Message #${row.id} (${row.threadId})`,
                snippetSource: row.content,
                fields: [row.content],
              },
      );
    case "system_files": {
      const dbHits = collectMatches(
        db.select().from(systemFiles).orderBy(asc(systemFiles.path)).all(),
        domain,
        needle,
        maxPerDomain,
        (row) => {
          if (isCoreSystemFilePath(row.path)) return null;
          const name = baseName(row.path);
          return {
            id: row.path,
            label: name,
            snippetSource: row.content || row.path,
            fields: [row.path, name, row.content],
          };
        },
      );
      if (dbHits.length >= maxPerDomain) return dbHits;
      const seenLower = new Set(
        dbHits.map((hit) =>
          normalizeWorkspaceFilePath(hit.id).toLowerCase(),
        ),
      );
      const sandboxHits = await scanSandboxSystemFiles(
        deps.sandboxClient,
        needle,
        maxPerDomain - dbHits.length,
        seenLower,
      );
      return [...dbHits, ...sandboxHits];
    }
    case "artifacts":
      return collectMatches(
        db
          .select()
          .from(artifacts)
          .orderBy(desc(artifacts.createdAt), asc(artifacts.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => ({
          id: row.id,
          label: row.title || row.fileName,
          snippetSource: `${row.title} (${row.fileName})`,
          fields: [row.title, row.fileName, row.sourcePath],
        }),
      );
    case "goals":
      return collectMatches(
        db
          .select()
          .from(goals)
          .orderBy(desc(goals.updatedAt), asc(goals.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => ({
          id: row.id,
          label: row.title,
          snippetSource: row.description || row.title,
          fields: [row.title, row.description],
        }),
      );
    case "feed":
      return collectMatches(
        db
          .select()
          .from(feedPosts)
          .orderBy(desc(feedPosts.createdAt), asc(feedPosts.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => ({
          id: row.id,
          label: row.title,
          snippetSource: row.summary || row.content || row.title,
          fields: [
            row.title,
            row.content,
            row.summary,
            row.url,
            row.source,
            row.tags,
          ],
        }),
      );
    case "ideas":
      // Strictly read-only DB query: never trigger starter-idea seeding!
      return collectMatches(
        db
          .select()
          .from(ideas)
          .orderBy(desc(ideas.updatedAt), asc(ideas.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => ({
          id: row.id,
          label: row.title,
          snippetSource: row.description || row.prompt || row.title,
          fields: [row.title, row.description, row.prompt],
        }),
      );
    case "routines":
      return collectMatches(
        db
          .select()
          .from(routines)
          .orderBy(desc(routines.createdAt), asc(routines.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => ({
          id: row.id,
          label: row.name,
          snippetSource: row.instruction || row.name,
          fields: [row.name, row.instruction],
        }),
      );
    case "event_hooks":
      return collectMatches(
        db
          .select()
          .from(eventHooks)
          .orderBy(desc(eventHooks.createdAt), asc(eventHooks.id))
          .all(),
        domain,
        needle,
        maxPerDomain,
        (row) => ({
          id: row.id,
          label: row.name,
          snippetSource: row.instruction || row.url || row.name,
          fields: [row.name, row.url, row.instruction, row.scriptPath],
        }),
      );
  }
}
