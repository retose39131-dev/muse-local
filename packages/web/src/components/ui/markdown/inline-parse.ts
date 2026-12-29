export interface LinkMatch {
  label: string;
  url: string;
  isImage: boolean;
  end: number;
}

export type InlineCodeMatch =
  | { closed: true; content: string; end: number }
  | { closed: false; raw: string; end: number };

export interface DelimitedMatch {
  content: string;
  end: number;
}

export interface AutolinkMatch {
  url: string;
  end: number;
}

export interface BareUrlMatch {
  rawUrl: string;
  end: number;
}

const ESCAPABLE_CHAR_RE = /[\\`*_{}[\]()#+\-.!~|>]/;
const AUTOLINK_RE = /^<((?:https?:\/\/|mailto:)[^\s>]+)>/i;
const BARE_URL_RE = /^https?:\/\/[^\s<>()\u3000-\u9fff\uff00-\uffef]+/i;
const TRAILING_PUNCT_RE = /[.,;:!?，。；：！？、）》】]+$/;

export function isEscapableChar(char: string): boolean {
  return ESCAPABLE_CHAR_RE.test(char);
}

export function parseInlineCodeAt(
  text: string,
  startIndex: number,
): InlineCodeMatch | null {
  if (text[startIndex] !== "`") return null;
  let run = 0;
  while (text[startIndex + run] === "`") run += 1;
  const fence = "`".repeat(run);
  const close = text.indexOf(fence, startIndex + run);
  if (close === -1) {
    return {
      closed: false,
      raw: fence,
      end: startIndex + run,
    };
  }
  let content = text.slice(startIndex + run, close);
  if (
    content.startsWith(" ") &&
    content.endsWith(" ") &&
    content.trim().length > 0
  ) {
    content = content.slice(1, -1);
  }
  return {
    closed: true,
    content,
    end: close + run,
  };
}

export function parseLinkAt(text: string, startIndex: number): LinkMatch | null {
  const isImage = text[startIndex] === "!" && text[startIndex + 1] === "[";
  const bracketStart = isImage ? startIndex + 1 : startIndex;
  if (text[bracketStart] !== "[") return null;
  let depth = 0;
  let bracketEnd = -1;
  for (let index = bracketStart; index < text.length; index += 1) {
    const char = text[index];
    if (char === "[" && text[index - 1] !== "\\") depth += 1;
    else if (char === "]" && text[index - 1] !== "\\") {
      depth -= 1;
      if (depth === 0) {
        bracketEnd = index;
        break;
      }
    }
  }
  if (bracketEnd === -1 || text[bracketEnd + 1] !== "(") return null;
  let parenDepth = 1;
  let parenEnd = -1;
  for (let index = bracketEnd + 2; index < text.length; index += 1) {
    const char = text[index];
    if (char === "(") parenDepth += 1;
    else if (char === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) {
        parenEnd = index;
        break;
      }
    }
  }
  if (parenEnd === -1) return null;
  const rawTarget = text.slice(bracketEnd + 2, parenEnd).trim();
  let url = rawTarget;
  if (url.startsWith("<") && url.includes(">")) {
    url = url.slice(1, url.indexOf(">"));
  } else {
    const titled = /^(\S+)(?:\s+["'][^"']*["'])$/.exec(url);
    if (titled?.[1]) url = titled[1];
  }
  return {
    label: text.slice(bracketStart + 1, bracketEnd),
    url,
    isImage,
    end: parenEnd + 1,
  };
}

export function parseAutolinkAt(
  text: string,
  startIndex: number,
): AutolinkMatch | null {
  if (text[startIndex] !== "<") return null;
  const match = AUTOLINK_RE.exec(text.slice(startIndex));
  if (!match?.[1]) return null;
  return {
    url: match[1],
    end: startIndex + match[0].length,
  };
}

export function parsePairedDelimiterAt(
  text: string,
  startIndex: number,
  delimiter: "**" | "__" | "~~",
): DelimitedMatch | null {
  if (!text.startsWith(delimiter, startIndex)) return null;
  const close = text.indexOf(delimiter, startIndex + delimiter.length);
  if (close === -1) return null;
  const content = text.slice(startIndex + delimiter.length, close).trim();
  if (!content) return null;
  return {
    content,
    end: close + delimiter.length,
  };
}

export function parseEmphasisAt(
  text: string,
  startIndex: number,
): DelimitedMatch | null {
  const char = text[startIndex];
  if ((char !== "*" && char !== "_") || text[startIndex + 1] === char) {
    return null;
  }
  if (char === "_") {
    const prev = text[startIndex - 1] ?? "";
    const next = text[startIndex + 1] ?? "";
    if (/[A-Za-z0-9]/.test(prev) || /\s/.test(next)) return null;
  }
  let close = -1;
  let searchFrom = startIndex + 1;
  while (searchFrom < text.length) {
    const candidate = text.indexOf(char, searchFrom);
    if (candidate === -1) break;
    if (char === "*") {
      close = candidate;
      break;
    }
    const before = text[candidate - 1] ?? "";
    const after = text[candidate + 1] ?? "";
    if (!/\s/.test(before) && !/[A-Za-z0-9]/.test(after)) {
      close = candidate;
      break;
    }
    searchFrom = candidate + 1;
  }
  if (close === -1) return null;
  const content = text.slice(startIndex + 1, close).trim();
  if (!content || content.includes("\n\n") || content.startsWith("_")) {
    return null;
  }
  return {
    content,
    end: close + 1,
  };
}

export function parseBareUrlAt(
  text: string,
  startIndex: number,
): BareUrlMatch | null {
  if (
    !text.startsWith("https://", startIndex) &&
    !text.startsWith("http://", startIndex)
  ) {
    return null;
  }
  if (startIndex > 0 && /[A-Za-z0-9]/.test(text[startIndex - 1] ?? "")) {
    return null;
  }
  const rest = text.slice(startIndex);
  const match = BARE_URL_RE.exec(rest);
  if (!match?.[0]) return null;
  const rawUrl = match[0].replace(TRAILING_PUNCT_RE, "");
  return {
    rawUrl,
    end: startIndex + rawUrl.length,
  };
}
