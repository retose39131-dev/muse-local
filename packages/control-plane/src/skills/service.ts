import type { SandboxClientLike } from "../sandbox/client.js";
import { BUILTIN_SKILLS } from "./builtin-skills.js";

export type SkillSource = "builtin" | "custom";

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  source: SkillSource;
  path: string;
  tags: string[];
  learned?: boolean;
}

export interface SkillDocument extends SkillSummary {
  content: string;
}

export interface ParsedSkillFrontmatter {
  name?: string;
  description?: string;
  tags: string[];
  learned?: boolean;
  body: string;
}

export interface SkillsServiceOptions {
  sandboxClient?: SandboxClientLike;
}

export const CUSTOM_SKILLS_DIR = "custom-skills";
export const MAX_CUSTOM_SKILLS = 20;
export const MAX_SKILL_BYTES = 64 * 1024;

function stripMatchingQuotes(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function normalizeTagList(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    const clean = stripMatchingQuotes(item).toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Dependency-free YAML frontmatter parser supporting `name`, `description`,
 * `tags` (inline array or YAML block list) and `learned` boolean.
 */
export function parseSkillFrontmatter(raw: string): ParsedSkillFrontmatter {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { tags: [], body: raw };
  const body = raw.slice(match[0].length);
  let name: string | undefined;
  let description: string | undefined;
  let learned: boolean | undefined;
  const collectedTags: string[] = [];
  let inTagBlock = false;

  for (const rawLine of (match[1] ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (inTagBlock) {
      if (line.startsWith("- ")) {
        collectedTags.push(line.slice(2));
        continue;
      }
      inTagBlock = false;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "name" && value) name = stripMatchingQuotes(value);
    else if (key === "description" && value) description = stripMatchingQuotes(value);
    else if (key === "tags") {
      if (value) {
        const inner = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
        collectedTags.push(...inner.split(","));
      } else {
        inTagBlock = true;
      }
    } else if (key === "learned") {
      const flag = stripMatchingQuotes(value).toLowerCase();
      if (flag === "true") learned = true;
      else if (flag === "false") learned = false;
    }
  }
  return {
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
    tags: normalizeTagList(collectedTags),
    ...(learned !== undefined ? { learned } : {}),
    body,
  };
}

export function extractMarkdownHeading(body: string, fallback: string): string {
  for (const line of body.split(/\r?\n/)) {
    const m = line.trim().match(/^#\s+(.+)$/);
    if (m?.[1]) return m[1].trim();
  }
  return fallback;
}

export function extractMarkdownSummary(body: string, fallback: string): string {
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("```")) continue;
    return trimmed.slice(0, 200);
  }
  return fallback;
}

export function resolveNestedDocPath(
  rawMatch: string,
  rootDir: string,
  allowedFileNames: readonly string[],
): { slug: string; workspacePath: string } | null {
  const normalized = rawMatch.replace(/\\/g, "/").replace(/^\.\/+/, "");
  if (!normalized || normalized.includes("..") || normalized.includes("\0")) return null;
  const prefix = `${rootDir}/`;
  const workspacePath = normalized.startsWith(prefix) ? normalized : `${prefix}${normalized}`;
  const parts = workspacePath.slice(prefix.length).split("/").filter(Boolean);
  if (parts.length < 2 || !allowedFileNames.includes(parts[parts.length - 1] ?? "")) return null;
  const slugParts = parts.slice(0, -1);
  if (slugParts.some((segment) => segment === "." || segment === "..")) return null;
  const slug = slugParts.join("/").trim();
  if (!slug || slug === "." || slug === "..") return null;
  return { slug, workspacePath };
}

function createAbortError(): Error {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return (
    signal?.aborted === true ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function truncateUtf8Bytes(content: string, maxBytes: number): string {
  const buf = Buffer.from(content, "utf8");
  if (buf.byteLength <= maxBytes) return content;
  return buf.subarray(0, maxBytes).toString("utf8").replace(/\uFFFD+$/, "");
}

function toSummary(doc: SkillDocument): SkillSummary {
  return {
    id: doc.id,
    name: doc.name,
    description: doc.description,
    source: doc.source,
    path: doc.path,
    tags: [...doc.tags],
    ...(doc.learned !== undefined ? { learned: doc.learned } : {}),
  };
}

function scoreSkill(doc: SkillDocument, query: string): number {
  const needle = query.trim().toLowerCase();
  if (!needle) return 1;
  const tokens = needle.split(/\s+/).filter(Boolean);
  const id = doc.id.toLowerCase();
  const name = doc.name.toLowerCase();
  const desc = doc.description.toLowerCase();
  const body = doc.content.toLowerCase();
  const tags = doc.tags.map((t) => t.toLowerCase());

  let score = 0;
  if (id === needle) score += 100;
  else if (id.includes(needle)) score += 60;
  if (name === needle) score += 80;
  else if (name.includes(needle)) score += 50;
  if (desc.includes(needle)) score += 25;

  for (const token of tokens) {
    if (tags.includes(token)) score += 40;
    else if (tags.some((tag) => tag.includes(token))) score += 20;
    if (id.includes(token)) score += 25;
    if (name.includes(token)) score += 20;
    if (desc.includes(token)) score += 12;
    if (body.includes(token)) score += 5;
  }
  return score;
}

export class SkillsService {
  private readonly sandboxClient?: SandboxClientLike;

  constructor(options: SkillsServiceOptions = {}) {
    this.sandboxClient = options.sandboxClient;
  }

  private builtinDocuments(): SkillDocument[] {
    return BUILTIN_SKILLS.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      source: "builtin",
      path: `builtin:${skill.id}/SKILL.md`,
      tags: [...skill.tags],
      content: skill.content,
    }));
  }

  private async loadCustomDocuments(signal?: AbortSignal): Promise<SkillDocument[]> {
    if (signal?.aborted) throw createAbortError();
    const client = this.sandboxClient;
    if (!client?.isConfigured() || typeof client.glob !== "function") return [];
    let matches: string[];
    try {
      const globbed = await client.glob("**/SKILL.md", CUSTOM_SKILLS_DIR, { signal });
      matches = Array.isArray(globbed.matches) ? globbed.matches : [];
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      return [];
    }

    const docs: SkillDocument[] = [];
    for (const rawMatch of matches.slice(0, MAX_CUSTOM_SKILLS)) {
      if (signal?.aborted) throw createAbortError();
      const resolved = resolveNestedDocPath(rawMatch, CUSTOM_SKILLS_DIR, ["SKILL.md"]);
      if (!resolved) continue;
      try {
        const file = await client.readFile(resolved.workspacePath, { signal });
        const bounded = truncateUtf8Bytes(file.content, MAX_SKILL_BYTES);
        const parsed = parseSkillFrontmatter(bounded);
        docs.push({
          id: resolved.slug,
          name: parsed.name ?? extractMarkdownHeading(parsed.body, resolved.slug),
          description:
            parsed.description ??
            extractMarkdownSummary(parsed.body, `Custom skill ${resolved.slug}`),
          source: "custom",
          path: resolved.workspacePath,
          tags: parsed.tags,
          ...(parsed.learned !== undefined ? { learned: parsed.learned } : {}),
          content: bounded,
        });
      } catch (error) {
        if (isAbortError(error, signal)) throw error;
        // Skip unreadable custom skill without breaking discovery.
      }
    }
    return docs;
  }

  private async loadAllDocuments(signal?: AbortSignal): Promise<SkillDocument[]> {
    const builtins = this.builtinDocuments();
    const builtinIds = new Set(builtins.map((doc) => doc.id.toLowerCase()));
    const customs = await this.loadCustomDocuments(signal);
    const merged: SkillDocument[] = [...builtins];
    const seen = new Set<string>(builtinIds);
    for (const custom of customs) {
      const rawKey = custom.id.toLowerCase();
      const effectiveDoc = builtinIds.has(rawKey)
        ? { ...custom, id: `custom:${custom.id}` }
        : custom;
      const key = effectiveDoc.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(effectiveDoc);
    }
    return merged;
  }

  async list(signal?: AbortSignal): Promise<SkillSummary[]> {
    return (await this.loadAllDocuments(signal)).map(toSummary);
  }

  async search(query?: string, limit = 10, signal?: AbortSignal): Promise<SkillSummary[]> {
    const boundedLimit = Math.min(Math.max(Math.trunc(limit || 10), 1), 20);
    const docs = await this.loadAllDocuments(signal);
    const needle = (query ?? "").trim();
    if (!needle) return docs.slice(0, boundedLimit).map(toSummary);
    return docs
      .map((doc) => ({ doc, score: scoreSkill(doc, needle) }))
      .filter((entry) => entry.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          (a.doc.source === b.doc.source
            ? a.doc.id.localeCompare(b.doc.id)
            : a.doc.source === "custom"
              ? -1
              : 1),
      )
      .slice(0, boundedLimit)
      .map((entry) => toSummary(entry.doc));
  }

  async read(id: string, signal?: AbortSignal): Promise<SkillDocument | null> {
    const needle = id.trim().toLowerCase();
    if (!needle) return null;
    const docs = await this.loadAllDocuments(signal);
    return (
      docs.find((d) => d.id.toLowerCase() === needle) ??
      docs.find((d) => d.name.toLowerCase() === needle) ??
      docs.find((d) => d.path.toLowerCase() === needle) ??
      null
    );
  }
}
