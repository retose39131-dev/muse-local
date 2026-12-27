export type Align = "left" | "right" | "center" | null;

export interface ListItem {
  text: string;
  task?: boolean;
  checked?: boolean;
  children: Block[];
}

export type Block =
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
