import type Database from "better-sqlite3";
import {
  containsCjk,
  escapeLikeTerm,
  searchMemoryCjk,
  type LexicalMemoryMatch,
} from "./memory-cjk.js";

/**
 * Ensures the SQLite FTS5 index and its sync triggers exist. Migrations create
 * them for fresh and existing databases; this guard keeps in-memory test
 * databases and partial migrations self-healing.
 */
export function ensureMemoryFts(sqlite: Database.Database): void {
  sqlite.exec(`
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  content,
  category,
  content='memories',
  content_rowid='id',
  tokenize='unicode61'
);
CREATE TRIGGER IF NOT EXISTS memories_fts_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content, category) VALUES (new.id, new.content, new.category);
END;
CREATE TRIGGER IF NOT EXISTS memories_fts_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, category) VALUES('delete', old.id, old.content, old.category);
END;
CREATE TRIGGER IF NOT EXISTS memories_fts_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, category) VALUES('delete', old.id, old.content, old.category);
  INSERT INTO memories_fts(rowid, content, category) VALUES (new.id, new.content, new.category);
END;
`);
}

export type MemoryFtsMatch = LexicalMemoryMatch;

const ENGLISH_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could",
  "do", "does", "for", "from", "had", "has", "have", "he", "her", "him",
  "how", "i", "if", "in", "into", "is", "it", "its", "me", "my", "of",
  "on", "or", "our", "please", "she", "should", "so", "that", "the",
  "their", "them", "then", "there", "they", "this", "to", "was", "we",
  "were", "what", "when", "where", "which", "who", "why", "will", "with",
  "would", "you", "your",
]);

function buildFtsQuery(raw: string): string | null {
  const tokens = raw
    .toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu);
  if (!tokens) return null;
  const unique = [
    ...new Set(
      tokens.filter(
        (token) => token.length > 1 && !ENGLISH_STOP_WORDS.has(token),
      ),
    ),
  ];
  if (unique.length === 0) return null;
  return unique
    .slice(0, 12)
    .map((token) => `"${token.replace(/"/g, '""')}"*`)
    .join(" OR ");
}

function searchMemoryFts(
  sqlite: Database.Database,
  rawQuery: string,
  limit: number,
): MemoryFtsMatch[] {
  const match = buildFtsQuery(rawQuery);
  if (!match) return [];
  try {
    return sqlite
      .prepare(
        `SELECT m.id AS id, bm25(memories_fts) AS rank
         FROM memories_fts
         JOIN memories m ON m.id = memories_fts.rowid
         WHERE memories_fts MATCH ?
         ORDER BY rank
         LIMIT ?`,
      )
      .all(match, limit) as MemoryFtsMatch[];
  } catch {
    return [];
  }
}

function searchMemoryLike(
  sqlite: Database.Database,
  rawQuery: string,
  limit: number,
): MemoryFtsMatch[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const escaped = escapeLikeTerm(trimmed);
  return sqlite
    .prepare(
      `SELECT id, -1 AS rank
       FROM memories
       WHERE content LIKE ? ESCAPE '\\' COLLATE NOCASE
       ORDER BY pinned DESC, updated_at DESC, id DESC
       LIMIT ?`,
    )
    .all(`%${escaped}%`, limit) as MemoryFtsMatch[];
}

/**
 * Unified lexical candidate search: uses FTS5 for Latin/word-delimited queries,
 * merges CJK n-gram scoring whenever the query contains CJK characters, and
 * falls back to escaped substring LIKE when FTS5 returns no hits.
 */
export function searchMemoryCandidates(
  sqlite: Database.Database,
  rawQuery: string,
  limit: number,
): MemoryFtsMatch[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const ftsMatches = searchMemoryFts(sqlite, trimmed, limit);
  if (!containsCjk(trimmed)) {
    return ftsMatches.length > 0
      ? ftsMatches
      : searchMemoryLike(sqlite, trimmed, limit);
  }
  const cjkMatches = searchMemoryCjk(sqlite, trimmed, limit, ENGLISH_STOP_WORDS);
  if (cjkMatches.length === 0) {
    return ftsMatches.length > 0
      ? ftsMatches
      : searchMemoryLike(sqlite, trimmed, limit);
  }
  if (ftsMatches.length === 0) return cjkMatches;
  const ftsIds = new Set(ftsMatches.map((m) => m.id));
  const merged: MemoryFtsMatch[] = cjkMatches.map((m) => ({
    id: m.id,
    rank: ftsIds.has(m.id) ? m.rank - 0.5 : m.rank,
  }));
  const seen = new Set(merged.map((m) => m.id));
  for (const match of ftsMatches) {
    if (!seen.has(match.id)) {
      seen.add(match.id);
      merged.push({ id: match.id, rank: -0.5 });
    }
  }
  merged.sort((a, b) => a.rank - b.rank);
  return merged.slice(0, limit);
}
