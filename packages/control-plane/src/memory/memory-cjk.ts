import type Database from "better-sqlite3";

const CJK_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const CJK_RUN_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;
const LATIN_TOKEN_RE = /[a-z0-9_]{2,}/gi;
const MIXED_LATIN_CJK_RE =
  /[a-z0-9][\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/giu;
const CJK_PHRASE_FILLER_RE =
  /为什么不|为什么|怎么不|怎么样|怎么|是不是|有没有|能不能|可以吗|请问|一下|这个|那个|什么|没有|不是|还是|可以|能否|帮我|给我|告诉|让你|回复我|记忆中|记忆里/gu;
const CJK_EDGE_PARTICLE_RE =
  /(?:^|[，。！？、；：\s])[你我他她它们]+|[吗呢啊吧呀嘛]+(?=$|[，。！？、；：\s])/gu;
const CJK_SINGLE_PARTICLES = new Set(
  Array.from("你我他她它们了的吗呢啊吧呀嘛这那个是不在有和与跟把被让给对从到为都就也还很太真里中"),
);
const CJK_STOP_BIGRAMS = new Set([
  "记忆",
  "对话",
  "回复",
  "一下",
  "一个",
  "一家",
  "可以",
  "现在",
  "觉得",
  "知道",
  "问题",
  "适合",
  "需要",
  "今天",
  "明天",
  "平时",
  "时候",
  "什么时候",
  "查一",
]);

export interface LexicalMemoryMatch {
  id: number;
  rank: number;
}

export function containsCjk(text: string): boolean {
  return CJK_RE.test(text);
}

export function escapeLikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, (value) => `\\${value}`);
}

function isPureParticleTerm(term: string): boolean {
  for (const ch of Array.from(term)) {
    if (!CJK_SINGLE_PARTICLES.has(ch)) return false;
  }
  return true;
}

function sampleHeadAndTail(items: readonly string[], cap: number): string[] {
  if (items.length <= cap) return [...items];
  const tailCount = Math.ceil(cap * 0.6);
  const headCount = cap - tailCount;
  return [...items.slice(0, headCount), ...items.slice(items.length - tailCount)];
}

function collectCjkNgrams(
  text: string,
  bigrams: Set<string>,
  trigrams: Set<string>,
  isolatedUnigrams: Set<string>,
): void {
  for (const run of text.match(CJK_RUN_RE) ?? []) {
    const chars = Array.from(run);
    if (chars.length === 1) {
      const ch = chars[0]!;
      if (!CJK_SINGLE_PARTICLES.has(ch)) isolatedUnigrams.add(ch);
      continue;
    }
    for (let i = 0; i + 1 < chars.length; i += 1) {
      const bg = chars[i]! + chars[i + 1]!;
      if (!CJK_STOP_BIGRAMS.has(bg) && !isPureParticleTerm(bg)) {
        bigrams.add(bg);
      }
      if (i + 2 < chars.length) {
        const tg = bg + chars[i + 2]!;
        if (!isPureParticleTerm(tg)) trigrams.add(tg);
      }
    }
  }
}

interface ExtractedCjkTerms {
  trigrams: string[];
  bigrams: string[];
  mixed: string[];
  latin: string[];
  unigrams: string[];
}

function extractCjkTerms(
  raw: string,
  englishStopWords: ReadonlySet<string>,
): ExtractedCjkTerms {
  const latin = sampleHeadAndTail(
    [
      ...new Set(
        (raw.toLowerCase().match(LATIN_TOKEN_RE) ?? []).filter(
          (token) => !englishStopWords.has(token),
        ),
      ),
    ],
    12,
  );
  const mixed = [
    ...new Set((raw.toLowerCase().match(MIXED_LATIN_CJK_RE) ?? [])),
  ].slice(0, 8);

  const bigrams = new Set<string>();
  const trigrams = new Set<string>();
  const isolatedUnigrams = new Set<string>();

  // 1. Collect from raw runs minus multi-char question phrases (preserves nouns
  //    like 吉他 / 酒吧 / 目的地 intact without stripping trailing/inner chars).
  const rawWithoutPhraseFillers = raw.replace(CJK_PHRASE_FILLER_RE, " ");
  collectCjkNgrams(rawWithoutPhraseFillers, bigrams, trigrams, isolatedUnigrams);

  // 2. Also split on pronoun/possessive particles (我的猫 -> 猫, 喝什么茶 -> 茶)
  //    to recover isolated 1-char CJK nouns without losing intact multi-char nouns.
  const particleSplit = rawWithoutPhraseFillers
    .replace(CJK_EDGE_PARTICLE_RE, " ")
    .replace(/[你我他她们的了呢吗啊吧呀嘛]/gu, " ");
  for (const run of particleSplit.match(CJK_RUN_RE) ?? []) {
    const chars = Array.from(run);
    if (chars.length === 1 && !CJK_SINGLE_PARTICLES.has(chars[0]!)) {
      isolatedUnigrams.add(chars[0]!);
    }
  }

  return {
    trigrams: sampleHeadAndTail([...trigrams], 24),
    bigrams: sampleHeadAndTail([...bigrams], 40),
    mixed,
    latin,
    unigrams: [...isolatedUnigrams].slice(0, 8),
  };
}

function matchesLatinWord(haystackLower: string, tokenLower: string): boolean {
  const escaped = tokenLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9_])${escaped}(?![a-z0-9_])`, "i").test(
    haystackLower,
  );
}

/**
 * CJK-aware lexical retrieval for SQLite databases indexed with FTS5 unicode61
 * (which does not segment Chinese/Japanese/Korean text). Evaluates CJK n-grams,
 * isolated single-char CJK nouns, mixed Latin+CJK tokens (e.g., C盘), and
 * word-boundary Latin tokens without truncating trailing query keywords.
 */
export function searchMemoryCjk(
  sqlite: Database.Database,
  rawQuery: string,
  limit: number,
  englishStopWords: ReadonlySet<string>,
): LexicalMemoryMatch[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const { trigrams, bigrams, mixed, latin, unigrams } = extractCjkTerms(
    trimmed,
    englishStopWords,
  );
  const queryTerms = [
    ...new Set([
      ...bigrams,
      ...mixed,
      ...latin,
      ...unigrams,
      ...(trigrams.length > 0 && bigrams.length === 0 ? trigrams : []),
    ]),
  ].slice(0, 56);
  if (queryTerms.length === 0) return [];

  const whereClause = queryTerms
    .map(() => `content LIKE ? ESCAPE '\\' COLLATE NOCASE`)
    .join(" OR ");
  const params = queryTerms.map((term) => `%${escapeLikeTerm(term)}%`);
  const rows = sqlite
    .prepare(
      `SELECT id, content, pinned, updated_at AS updatedAt
       FROM memories
       WHERE ${whereClause}
       ORDER BY pinned DESC, updated_at DESC, id DESC
       LIMIT 1000`,
    )
    .all(...params) as Array<{
    id: number;
    content: string;
    pinned: number;
    updatedAt: number;
  }>;
  if (rows.length === 0) return [];

  const lowerQuery = trimmed.toLowerCase();
  const scored: Array<{
    id: number;
    score: number;
    cjkHits: number;
    pinned: number;
    updatedAt: number;
  }> = [];
  for (const row of rows) {
    const lower = row.content.toLowerCase();
    let score = 0;
    let cjkHits = 0;
    if (lowerQuery.length >= 2 && lower.includes(lowerQuery)) {
      score += 4;
    }
    for (const tg of trigrams) {
      if (lower.includes(tg)) {
        score += 3;
        cjkHits += 1;
      }
    }
    for (const bg of bigrams) {
      if (lower.includes(bg)) {
        score += 2;
        cjkHits += 1;
      }
    }
    for (const mx of mixed) {
      if (lower.includes(mx)) {
        score += 2.5;
        cjkHits += 1;
      }
    }
    for (const ug of unigrams) {
      if (lower.includes(ug)) {
        score += 1.5;
        cjkHits += 1;
      }
    }
    for (const token of latin) {
      if (matchesLatinWord(lower, token)) {
        score += 1;
      }
    }
    if (score > 0) {
      scored.push({
        id: row.id,
        score,
        cjkHits,
        pinned: row.pinned,
        updatedAt: row.updatedAt,
      });
    }
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.cjkHits - a.cjkHits ||
      b.pinned - a.pinned ||
      b.updatedAt - a.updatedAt ||
      b.id - a.id,
  );
  return scored.slice(0, limit).map((item) => ({
    id: item.id,
    rank: -item.score,
  }));
}
