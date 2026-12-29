import type { ReactNode } from "react";
import {
  isEscapableChar,
  parseAutolinkAt,
  parseBareUrlAt,
  parseEmphasisAt,
  parseInlineCodeAt,
  parseLinkAt,
  parsePairedDelimiterAt,
} from "./inline-parse";
import {
  sanitizeMarkdownHref,
  sanitizeMarkdownImageSrc,
} from "./sanitize-url";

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
  const pushNode = (node: ReactNode, nextIndex: number) => {
    flushBuffer();
    nodes.push(node);
    index = nextIndex;
    tokenIndex += 1;
  };

  while (index < text.length) {
    const char = text[index] ?? "";
    const rest = text.slice(index);
    const key = `${keyPrefix}-${tokenIndex}`;

    if (
      char === "\\" &&
      index + 1 < text.length &&
      isEscapableChar(text[index + 1] ?? "")
    ) {
      buffer += text[index + 1];
      index += 2;
      continue;
    }

    const codeSpan = parseInlineCodeAt(text, index);
    if (codeSpan) {
      if (codeSpan.closed) {
        pushNode(
          <code
            key={key}
            className="rounded-8 bg-fill-code-block px-1.5 py-0.5 font-mono text-[0.9em] text-text-primary"
          >
            {codeSpan.content}
          </code>,
          codeSpan.end,
        );
      } else {
        buffer += codeSpan.raw;
        index = codeSpan.end;
      }
      continue;
    }

    if (
      (char === "[" && rest.includes("](")) ||
      (char === "!" && text[index + 1] === "[" && rest.includes("]("))
    ) {
      const link = parseLinkAt(text, index);
      if (link) {
        if (link.isImage) {
          const safeImageSrc = sanitizeMarkdownImageSrc(link.url);
          pushNode(
            safeImageSrc ? (
              <img
                key={key}
                data-testid="markdown-image"
                src={safeImageSrc}
                alt={link.label}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="my-1 max-h-72 max-w-full rounded-12 border border-fill-divider"
              />
            ) : (
              <span key={key} data-testid="markdown-unsafe-image">
                {link.label}
              </span>
            ),
            link.end,
          );
        } else {
          const safeHref = sanitizeMarkdownHref(link.url);
          pushNode(
            safeHref ? (
              <a
                key={key}
                data-testid="markdown-link"
                href={safeHref}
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
            link.end,
          );
        }
        continue;
      }
    }

    const autolink = parseAutolinkAt(text, index);
    const safeAuto = autolink ? sanitizeMarkdownHref(autolink.url) : null;
    if (autolink && safeAuto) {
      pushNode(
        <a
          key={key}
          data-testid="markdown-link"
          href={safeAuto}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent underline underline-offset-2 hover:text-[var(--accent-hover)]"
        >
          {safeAuto}
        </a>,
        autolink.end,
      );
      continue;
    }

    const strong =
      parsePairedDelimiterAt(text, index, "**") ??
      parsePairedDelimiterAt(text, index, "__");
    if (strong) {
      pushNode(
        <strong key={key} className="font-semibold text-inherit">
          {renderInline(strong.content, `${key}-strong`)}
        </strong>,
        strong.end,
      );
      continue;
    }

    const strike = parsePairedDelimiterAt(text, index, "~~");
    if (strike) {
      pushNode(
        <del key={key} className="line-through opacity-80">
          {renderInline(strike.content, `${key}-del`)}
        </del>,
        strike.end,
      );
      continue;
    }

    const emphasis = parseEmphasisAt(text, index);
    if (emphasis) {
      pushNode(
        <em key={key} className="italic">
          {renderInline(emphasis.content, `${key}-em`)}
        </em>,
        emphasis.end,
      );
      continue;
    }

    const bareUrl = parseBareUrlAt(text, index);
    const safeBare = bareUrl ? sanitizeMarkdownHref(bareUrl.rawUrl) : null;
    if (bareUrl && safeBare) {
      pushNode(
        <a
          key={key}
          data-testid="markdown-link"
          href={safeBare}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-accent underline underline-offset-2 hover:text-[var(--accent-hover)]"
        >
          {bareUrl.rawUrl}
        </a>,
        bareUrl.end,
      );
      continue;
    }

    buffer += char;
    index += 1;
  }

  flushBuffer();
  if (trailing) nodes.push(trailing);
  return nodes;
}
