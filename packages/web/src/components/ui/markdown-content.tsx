import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Copy } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { CodeBlock } from "./code-block";
import { Separator } from "./separator";

export interface MarkdownContentProps {
  content: string;
  className?: string;
  testId?: string;
  /** Optional trailing node (for example a streaming cursor) appended to the last block. */
  trailing?: ReactNode;
}

type Align = "left" | "right" | "center" | null;

interface ListItem {
  text: string;
  task?: boolean;
  checked?: boolean;
  children: Block[];
}

type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "code"; language: string; code: string }
  | {
      kind: "list";
      ordered: boolean;
      start: number;
      items: ListItem[];
    }
  | { kind: "blockquote"; blocks: Block[] }
  | {
      kind: "table";
      header: string[];
      align: Align[];
      rows: string[][];
    }
  | { kind: "hr" };

interface ListMarker {
  indent: number;
  ordered: boolean;
  start: number;
  content: string;
}

const FENCE_OPEN = /^\s*(`{3,}|~{3,})(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*$/;
const BLOCKQUOTE_LINE = /^\s{0,3}>\s?(.*)$/;
const LIST_MARKER = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const TASK_PREFIX = /^\[([ xX])\]\s+(.*)$/;

function countIndent(value: string): number {
  let indent = 0;
  for (const char of value) {
    if (char === " ") indent += 1;
    else if (char === "\t") indent += 4;
    else break;
  }
  return indent;
}

function matchListMarker(line: string): ListMarker | null {
  const match = LIST_MARKER.exec(line);
  if (!match) return null;
  const marker = match[2] ?? "-";
  const ordered = /\d/.test(marker);
  const start = ordered ? Number.parseInt(marker, 10) || 1 : 1;
  return {
    indent: countIndent(match[1] ?? ""),
    ordered,
    start,
    content: match[3] ?? "",
  };
}

function splitTableRow(line: string): string[] {
  let source = line.trim();
  if (source.startsWith("|")) source = source.slice(1);
  if (source.endsWith("|") && !source.endsWith("\\|")) {
    source = source.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  let codeRun = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? "";
    if (char === "\\" && source[index + 1] === "|") {
      current += "|";
      index += 1;
      continue;
    }
    if (char === "`") {
      let run = 0;
      while (source[index + run] === "`") run += 1;
      if (!inCode) {
        inCode = true;
        codeRun = run;
      } else if (run === codeRun) {
        inCode = false;
      }
      current += "`".repeat(run);
      index += run - 1;
      continue;
    }
    if (char === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableSeparator(line: string): Align[] | null {
  if (!line.includes("|")) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const align: Align[] = [];
  for (const cell of cells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    align.push(
      left && right ? "center" : right ? "right" : left ? "left" : null,
    );
  }
  return align;
}

function startsBlock(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  if (FENCE_OPEN.test(line)) return true;
  if (HEADING.test(line)) return true;
  if (BLOCKQUOTE_LINE.test(line)) return true;
  if (LIST_MARKER.test(line)) return true;
  if (HR.test(line)) return true;
  if (
    line.includes("|") &&
    index + 1 < lines.length &&
    parseTableSeparator(lines[index + 1] ?? "") !== null
  ) {
    return true;
  }
  return false;
}

function parseList(
  lines: string[],
  startIndex: number,
  baseIndent: number,
): { block: Extract<Block, { kind: "list" }>; nextIndex: number } {
  const first = matchListMarker(lines[startIndex] ?? "");
  const ordered = first?.ordered ?? false;
  const start = first?.start ?? 1;
  const items: ListItem[] = [];
  let index = startIndex;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      let lookahead = index + 1;
      while (
        lookahead < lines.length &&
        (lines[lookahead] ?? "").trim() === ""
      ) {
        lookahead += 1;
      }
      const nextMarker = matchListMarker(lines[lookahead] ?? "");
      if (
        nextMarker &&
        nextMarker.indent === baseIndent &&
        nextMarker.ordered === ordered
      ) {
        index = lookahead;
        continue;
      }
      break;
    }
    const marker = matchListMarker(line);
    if (
      !marker ||
      marker.indent !== baseIndent ||
      marker.ordered !== ordered
    ) {
      break;
    }
    let task: boolean | undefined;
    let checked: boolean | undefined;
    let firstText = marker.content;
    const taskMatch = TASK_PREFIX.exec(firstText);
    if (taskMatch) {
      task = true;
      checked = taskMatch[1]?.toLowerCase() === "x";
      firstText = taskMatch[2] ?? "";
    }
    const textParts = [firstText];
    const children: Block[] = [];
    index += 1;

    while (index < lines.length) {
      const nextLine = lines[index] ?? "";
      if (nextLine.trim() === "") {
        let lookahead = index + 1;
        while (
          lookahead < lines.length &&
          (lines[lookahead] ?? "").trim() === ""
        ) {
          lookahead += 1;
        }
        if (lookahead >= lines.length) break;
        const nextMarker = matchListMarker(lines[lookahead] ?? "");
        const nextIndent = nextMarker
          ? nextMarker.indent
          : countIndent(lines[lookahead] ?? "");
        if (nextIndent > baseIndent) {
          index += 1;
          continue;
        }
        break;
      }
      const nextMarker = matchListMarker(nextLine);
      if (nextMarker) {
        if (nextMarker.indent > baseIndent) {
          const nested = parseList(lines, index, nextMarker.indent);
          children.push(nested.block);
          index = nested.nextIndex;
          continue;
        }
        break;
      }
      const indent = countIndent(nextLine);
      if (indent > baseIndent) {
        const trimmed = nextLine.trim();
        if (children.length === 0) {
          textParts.push(trimmed);
        } else {
          const lastChild = children[children.length - 1];
          if (lastChild?.kind === "paragraph") {
            lastChild.text = lastChild.text
              ? `${lastChild.text}\n${trimmed}`
              : trimmed;
          } else {
            children.push({ kind: "paragraph", text: trimmed });
          }
        }
        index += 1;
        continue;
      }
      break;
    }

    items.push({
      text: textParts.join("\n"),
      ...(task ? { task: true, checked } : {}),
      children,
    });
  }

  return {
    block: { kind: "list", ordered, start, items },
    nextIndex: index,
  };
}

export function parseMarkdownBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const fence = FENCE_OPEN.exec(line);
    if (fence) {
      const fenceToken = fence[1] ?? "```";
      const fenceChar = fenceToken[0] ?? "`";
      const fenceLength = fenceToken.length;
      const language =
        (fence[2] ?? "").trim().split(/\s+/)[0]?.replace(/[{}]/g, "") ?? "";
      const codeLines: string[] = [];
      index += 1;
      const closePattern = new RegExp(
        `^\\s*${fenceChar === "`" ? "`" : "~"}{${fenceLength},}\\s*$`,
      );
      while (index < lines.length) {
        const candidate = lines[index] ?? "";
        if (closePattern.test(candidate)) {
          index += 1;
          break;
        }
        codeLines.push(candidate);
        index += 1;
      }
      blocks.push({
        kind: "code",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        kind: "heading",
        level: heading[1]?.length ?? 1,
        text: (heading[2] ?? "").replace(/\s+#+\s*$/, "").trim(),
      });
      index += 1;
      continue;
    }

    if (HR.test(line)) {
      blocks.push({ kind: "hr" });
      index += 1;
      continue;
    }

    if (
      line.includes("|") &&
      index + 1 < lines.length &&
      parseTableSeparator(lines[index + 1] ?? "")
    ) {
      const align = parseTableSeparator(lines[index + 1] ?? "") ?? [];
      const header = splitTableRow(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length) {
        const rowLine = lines[index] ?? "";
        if (rowLine.trim() === "" || !rowLine.includes("|")) break;
        if (startsBlock(lines, index) && !matchListMarker(rowLine)) break;
        rows.push(splitTableRow(rowLine));
        index += 1;
      }
      blocks.push({ kind: "table", header, align, rows });
      continue;
    }

    if (BLOCKQUOTE_LINE.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length) {
        const candidate = lines[index] ?? "";
        const match = BLOCKQUOTE_LINE.exec(candidate);
        if (!match) break;
        quoteLines.push(match[1] ?? "");
        index += 1;
      }
      blocks.push({
        kind: "blockquote",
        blocks: parseMarkdownBlocks(quoteLines.join("\n")),
      });
      continue;
    }

    const marker = matchListMarker(line);
    if (marker) {
      const parsed = parseList(lines, index, marker.indent);
      blocks.push(parsed.block);
      index = parsed.nextIndex;
      continue;
    }

    const paragraphLines: string[] = [line];
    index += 1;
    while (index < lines.length) {
      const candidate = lines[index] ?? "";
      if (candidate.trim() === "") break;
      if (startsBlock(lines, index)) break;
      paragraphLines.push(candidate);
      index += 1;
    }
    blocks.push({ kind: "paragraph", text: paragraphLines.join("\n").trim() });
  }

  return blocks;
}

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

function renderInline(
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

function CodeFence({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard
      .writeText(code)
      .then(() => {
        setCopied(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => undefined);
  };

  return (
    <div
      data-testid="markdown-code-fence"
      className="overflow-hidden rounded-16 border border-fill-divider bg-fill-code-block"
    >
      <div className="flex items-center gap-2 border-b border-fill-divider px-3 py-1.5">
        <span
          data-testid="markdown-code-language"
          className="rounded-full bg-fill-secondary px-2 py-0.5 font-mono text-caption-1 text-text-secondary"
        >
          {language || "text"}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="markdown-code-copy"
          aria-label={copied ? t("Copied") : t("Copy")}
          onClick={handleCopy}
          className="ml-auto h-7 rounded-full px-2 text-caption-1"
        >
          {copied ? (
            <Check className="size-3.5" aria-hidden />
          ) : (
            <Copy className="size-3.5" aria-hidden />
          )}
          <span>{copied ? t("Copied") : t("Copy")}</span>
        </Button>
      </div>
      <CodeBlock
        code={code}
        language={language}
        testId="markdown-code-block"
      />
    </div>
  );
}

const HEADING_CLASS: Record<number, string> = {
  1: "text-title-2-medium",
  2: "text-title-3-emphasized",
  3: "text-subheadline-medium",
  4: "text-footnote-medium",
  5: "text-footnote-medium",
  6: "text-caption-1 uppercase tracking-wide",
};

function renderBlocks(
  blocks: Block[],
  keyPrefix: string,
  trailing?: ReactNode,
): ReactNode[] {
  return blocks.map((block, blockIndex) =>
    renderBlock(
      block,
      `${keyPrefix}-${blockIndex}`,
      blockIndex === blocks.length - 1 ? trailing : undefined,
    ),
  );
}

function renderBlock(
  block: Block,
  key: string,
  trailing?: ReactNode,
): ReactNode {
  switch (block.kind) {
    case "paragraph":
      return (
        <p
          key={key}
          data-testid="markdown-paragraph"
          className="whitespace-pre-wrap break-words text-response text-inherit"
        >
          {renderInline(block.text, `${key}-inline`, trailing)}
        </p>
      );
    case "heading": {
      const Tag = `h${Math.min(6, Math.max(1, block.level))}` as
        | "h1"
        | "h2"
        | "h3"
        | "h4"
        | "h5"
        | "h6";
      return (
        <Tag
          key={key}
          className={cn(
            "break-words text-inherit",
            HEADING_CLASS[block.level] ?? HEADING_CLASS[3],
          )}
        >
          {renderInline(block.text, `${key}-inline`, trailing)}
        </Tag>
      );
    }
    case "code":
      return (
        <Fragment key={key}>
          <CodeFence code={block.code} language={block.language} />
          {trailing}
        </Fragment>
      );
    case "hr":
      return (
        <Fragment key={key}>
          <Separator />
          {trailing}
        </Fragment>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          data-testid="markdown-blockquote"
          className="border-l-[3px] border-fill-divider pl-3 text-text-secondary"
        >
          {renderBlocks(block.blocks, `${key}-quote`, trailing)}
        </blockquote>
      );
    case "table":
      return (
        <Fragment key={key}>
          <div
            data-testid="markdown-table-scroll"
            className="muse-scrollbar max-w-full overflow-x-auto rounded-12 border border-fill-divider"
          >
            <table
              data-testid="markdown-table"
              className="w-full min-w-[320px] border-collapse text-left text-footnote leading-5"
            >
              <thead className="bg-fill-secondary">
                <tr>
                  {block.header.map((cell, cellIndex) => (
                    <th
                      key={cellIndex}
                      scope="col"
                      style={{
                        textAlign: block.align[cellIndex] ?? undefined,
                      }}
                      className="whitespace-nowrap px-3 py-2 text-caption-1 font-semibold text-text-secondary"
                    >
                      {renderInline(cell, `${key}-th-${cellIndex}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-fill-divider">
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="align-top">
                    {block.header.map((_, cellIndex) => (
                      <td
                        key={cellIndex}
                        style={{
                          textAlign: block.align[cellIndex] ?? undefined,
                        }}
                        className="break-words px-3 py-2 text-text-primary"
                      >
                        {renderInline(
                          row[cellIndex] ?? "",
                          `${key}-td-${rowIndex}-${cellIndex}`,
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {trailing}
        </Fragment>
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag
          key={key}
          className={cn(
            "flex flex-col gap-1 pl-5 text-response text-inherit",
            block.ordered ? "list-decimal" : "list-disc",
          )}
          {...(block.ordered && block.start !== 1
            ? { start: block.start }
            : {})}
        >
          {block.items.map((item, itemIndex) => {
            const isLastItem = itemIndex === block.items.length - 1;
            const itemTrailing = isLastItem ? trailing : undefined;
            const inlineTrailing =
              isLastItem && item.children.length === 0
                ? itemTrailing
                : undefined;
            return (
              <li
                key={itemIndex}
                data-testid="markdown-list-item"
                data-task={item.task ? (item.checked ? "true" : "false") : undefined}
                className={cn(
                  "break-words",
                  item.task
                    ? "flex list-none items-start gap-2"
                    : "marker:text-text-tertiary",
                )}
              >
                {item.task ? (
                  <Checkbox
                    checked={Boolean(item.checked)}
                    disabled
                    ariaLabel={item.text}
                    className="mt-0.5 size-4"
                  />
                ) : null}
                <span className="min-w-0">
                  {renderInline(item.text, `${key}-li-${itemIndex}`, inlineTrailing)}
                  {item.children.length > 0 ? (
                    <div className="mt-1 flex flex-col gap-1">
                      {renderBlocks(
                        item.children,
                        `${key}-li-${itemIndex}-child`,
                        isLastItem ? itemTrailing : undefined,
                      )}
                    </div>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ListTag>
      );
    }
  }
}

/**
 * Pure presentational GFM Markdown renderer used by chat messages and previews.
 * Supports headings, tables, lists, blockquotes, code fences with copy, and
 * safe external links. It never touches business APIs or raw HTML injection.
 */
export function MarkdownContent({
  content,
  className,
  testId = "markdown-content",
  trailing,
}: MarkdownContentProps) {
  const blocks = parseMarkdownBlocks(content);
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 break-words text-response text-inherit",
        className,
      )}
    >
      {renderBlocks(blocks, "md", trailing)}
    </div>
  );
}
