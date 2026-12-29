import { LIST_MARKER, matchListMarker, parseListBlock } from "./parse-list";
import { isTableStart, parseTableBlock } from "./parse-table";
import type { Block } from "./types";

export type { Align, Block, ListItem } from "./types";

const FENCE_OPEN = /^\s*(`{3,}|~{3,})(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*$/;
const BLOCKQUOTE_LINE = /^\s{0,3}>\s?(.*)$/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;

function startsBlock(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? "";
  if (FENCE_OPEN.test(line)) return true;
  if (HEADING.test(line)) return true;
  if (BLOCKQUOTE_LINE.test(line)) return true;
  if (LIST_MARKER.test(line)) return true;
  if (HR.test(line)) return true;
  return isTableStart(lines, index);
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
      blocks.push({ kind: "code", language, code: codeLines.join("\n") });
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

    if (isTableStart(lines, index)) {
      const parsed = parseTableBlock(
        lines,
        index,
        (rowIndex) =>
          startsBlock(lines, rowIndex) &&
          !matchListMarker(lines[rowIndex] ?? ""),
      );
      blocks.push(parsed.block);
      index = parsed.nextIndex;
      continue;
    }

    if (BLOCKQUOTE_LINE.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length) {
        const match = BLOCKQUOTE_LINE.exec(lines[index] ?? "");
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
      const parsed = parseListBlock(lines, index, marker.indent);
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
