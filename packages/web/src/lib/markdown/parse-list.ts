import type { Block, ListItem } from "./types";

export interface ListMarker {
  indent: number;
  ordered: boolean;
  start: number;
  content: string;
}

export const LIST_MARKER = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TASK_PREFIX = /^\[([ xX])\]\s+(.*)$/;

export function countIndent(value: string): number {
  let indent = 0;
  for (const char of value) {
    if (char === " ") indent += 1;
    else if (char === "\t") indent += 4;
    else break;
  }
  return indent;
}

export function matchListMarker(line: string): ListMarker | null {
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

export function parseListBlock(
  lines: readonly string[],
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
          const nested = parseListBlock(lines, index, nextMarker.indent);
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
