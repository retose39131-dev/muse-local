import type Database from "better-sqlite3";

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

export interface MemoryFtsMatch {
  id: number;
  rank: number;
}

/**
 * Builds a safe FTS5 MATCH query from free-form text. Uses OR across meaningful
 * tokens so a question like "What coffee should I order?" still retrieves a
 * memory about coffee preferences.
 */
export function buildFtsQuery(raw: string): string | null {
  const tokens = raw
    .toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu);
  if (!tokens) return null;
  const stopWords = new Set([
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "but",
    "by",
    "can",
    "could",
    "do",
    "does",
    "for",
    "from",
    "had",
    "has",
    "have",
    "he",
    "her",
    "him",
    "how",
    "i",
    "if",
    "in",
    "into",
    "is",
    "it",
    "its",
    "me",
    "my",
    "of",
    "on",
    "or",
    "our",
    "please",
    "she",
    "should",
    "so",
    "that",
    "the",
    "their",
    "them",
    "then",
    "there",
    "they",
    "this",
    "to",
    "was",
    "we",
    "were",
    "what",
    "when",
    "where",
    "which",
    "who",
    "why",
    "will",
    "with",
    "would",
    "you",
    "your",
  ]);
  const unique = [
    ...new Set(
      tokens.filter(
        (token) => token.length > 1 && !stopWords.has(token),
      ),
    ),
  ];
  if (unique.length === 0) return null;
  return unique
    .slice(0, 12)
    .map((token) => `"${token.replace(/"/g, '""')}"*`)
    .join(" OR ");
}

export function searchMemoryFts(
  sqlite: Database.Database,
  rawQuery: string,
  limit: number,
): MemoryFtsMatch[] {
  const match = buildFtsQuery(rawQuery);
  if (!match) return [];
  try {
    const rows = sqlite
      .prepare(
        `SELECT m.id AS id, bm25(memories_fts) AS rank
         FROM memories_fts
         JOIN memories m ON m.id = memories_fts.rowid
         WHERE memories_fts MATCH ?
         ORDER BY rank
         LIMIT ?`,
      )
      .all(match, limit) as MemoryFtsMatch[];
    return rows;
  } catch {
    return [];
  }
}

export function searchMemoryLike(
  sqlite: Database.Database,
  rawQuery: string,
  limit: number,
): MemoryFtsMatch[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const escaped = trimmed.replace(/[%_]/g, (value) => `\\${value}`);
  const rows = sqlite
    .prepare(
      `SELECT id, 0 AS rank
       FROM memories
       WHERE content LIKE ? ESCAPE '\\' COLLATE NOCASE
       ORDER BY pinned DESC, updated_at DESC, id DESC
       LIMIT ?`,
    )
    .all(`%${escaped}%`, limit) as MemoryFtsMatch[];
  return rows;
}
