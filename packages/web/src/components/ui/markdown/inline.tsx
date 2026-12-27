import type { ReactNode } from "react";

function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/[\u0000-\u001F\u007F\s]+/g, "");
  const lower = cleaned.toLowerCase();
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:")
  ) {
    return trimmed;
  }
  return null;
}

interface LinkMatch {
  label: string;
  url: string;
  isImage: boolean;
  end: number;
}

function parseLinkAt(text: string, startIndex: number): LinkMatch | null {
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

export function renderInline(
  text: string,
  keyPrefix: string,
  trailing?: ReactNode,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let buffer = "";
  let tokenIndex = 0;
  let index = 0;

  const flushBuffer = () => {
    if (buffer) {
      nodes.push(buffer);
      buffer = "";
    }
  };
  const pushNode = (node: ReactNode, consumeLength: number) => {
    flushBuffer();
    nodes.push(node);
    index += consumeLength;
    tokenIndex += 1;
  };

  while (index < text.length) {
    const char = text[index] ?? "";
    const rest = text.slice(index);
    const key = `${keyPrefix}-${tokenIndex}`;

    if (
      char === "\\" &&
      index + 1 < text.length &&
      /[\\`*_{}[\]()#+\-.!~|>]/.test(text[index + 1] ?? "")
    ) {
      buffer += text[index + 1];
      index += 2;
      continue;
    }

    if (char === "`") {
      let run = 0;
      while (text[index + run] === "`") run += 1;
      const fence = "`".repeat(run);
      const close = text.indexOf(fence, index + run);
      if (close !== -1) {
        let code = text.slice(index + run, close);
        if (
          code.startsWith(" ") &&
          code.endsWith(" ") &&
          code.trim().length > 0
        ) {
          code = code.slice(1, -1);
        }
        pushNode(
          <code
            key={key}
            className="rounded-8 bg-fill-code-block px-1.5 py-0.5 font-mono text-[0.9em] text-text-primary"
          >
            {code}
          </code>,
          close + run - index,
        );
        continue;
      }
      buffer += fence;
      index += run;
      continue;
    }

    if (
      (char === "[" && rest.includes("](")) ||
      (char === "!" && text[index + 1] === "[" && rest.includes("]("))
    ) {
      const link = parseLinkAt(text, index);
      if (link) {
        const safe = sanitizeUrl(link.url);
        if (link.isImage) {
          pushNode(
            safe ? (
              <img
                key={key}
                data-testid="markdown-image"
                src={safe}
                alt={link.label}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="my-1 max-h-72 max-w-full rounded-12 border border-fill-divider"
              />
            ) : (
              link.label
            ),
            link.end - index,
          );
        } else {
          pushNode(
            safe ? (
              <a
                key={key}
                data-testid="markdown-link"
                href={safe}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent underline underline-offset-2 hover:text-[var(--accent-hover)]"
              >
                {renderInline(link.label, `${key}-label`)}
              </a>
            ) : (
              <span key={key} data-testid="markdown-unsafe-link">
                {renderInline(link.label, `${key}-label`)}
              </span>
            ),
            link.end - index,
          );
        }
        continue;
      }
    }

    if (char === "<") {
      const auto = /^<((?:https?:\/\/|mailto:)[^\s>]+)>/i.exec(rest);
      const safe = auto ? sanitizeUrl(auto[1] ?? "") : null;
      if (auto && safe) {
        pushNode(
          <a
            key={key}
            data-testid="markdown-link"
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent underline underline-offset-2 hover:text-[var(--accent-hover)]"
          >
            {safe}
          </a>,
          auto[0].length,
        );
        continue;
      }
    }

    if (rest.startsWith("**") || rest.startsWith("__")) {
      const delimiter = rest.slice(0, 2);
      const close = text.indexOf(delimiter, index + 2);
      if (close !== -1) {
        const inner = text.slice(index + 2, close).trim();
        if (inner) {
          pushNode(
            <strong key={key} className="font-semibold text-inherit">
              {renderInline(inner, `${key}-strong`)}
            </strong>,
            close + 2 - index,
          );
          continue;
        }
      }
    }

    if (rest.startsWith("~~")) {
      const close = text.indexOf("~~", index + 2);
      if (close !== -1) {
        const inner = text.slice(index + 2, close).trim();
        if (inner) {
          pushNode(
            <del key={key} className="line-through opacity-80">
              {renderInline(inner, `${key}-del`)}
            </del>,
            close + 2 - index,
          );
          continue;
        }
      }
    }

    if ((char === "*" || char === "_") && text[index + 1] !== char) {
      let allowed = true;
      if (char === "_") {
        const prev = text[index - 1] ?? "";
        const next = text[index + 1] ?? "";
        if (/[A-Za-z0-9]/.test(prev) || /\s/.test(next)) allowed = false;
      }
      let close = -1;
      if (allowed) {
        let searchFrom = index + 1;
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
      }
      if (close !== -1) {
        const inner = text.slice(index + 1, close).trim();
        if (inner && !inner.includes("\n\n") && !inner.startsWith("_")) {
          pushNode(
            <em key={key} className="italic">
              {renderInline(inner, `${key}-em`)}
            </em>,
            close + 1 - index,
          );
          continue;
        }
      }
    }

    if (
      (rest.startsWith("https://") || rest.startsWith("http://")) &&
      (index === 0 || !/[A-Za-z0-9]/.test(text[index - 1] ?? ""))
    ) {
      const match =
        /^https?:\/\/[^\s<>()\u3000-\u9fff\uff00-\uffef]+/i.exec(rest);
      if (match) {
        const rawUrl = (match[0] ?? "").replace(
          /[.,;:!?，。；：！？、）》】]+$/,
          "",
        );
        const safe = sanitizeUrl(rawUrl);
        if (safe) {
          pushNode(
            <a
              key={key}
              data-testid="markdown-link"
              href={safe}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-accent underline underline-offset-2 hover:text-[var(--accent-hover)]"
            >
              {rawUrl}
            </a>,
            rawUrl.length,
          );
          continue;
        }
      }
    }

    buffer += char;
    index += 1;
  }

  flushBuffer();
  if (trailing) nodes.push(trailing);
  return nodes;
}
