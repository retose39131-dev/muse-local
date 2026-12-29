import type { Align, Block } from "./types";

export function splitTableRow(line: string): string[] {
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

export function parseTableSeparator(line: string): Align[] | null {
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

export function isTableStart(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? "";
  return (
    line.includes("|") &&
    index + 1 < lines.length &&
    parseTableSeparator(lines[index + 1] ?? "") !== null
  );
}

export function parseTableBlock(
  lines: readonly string[],
  startIndex: number,
  isBreakingBlock: (index: number) => boolean,
): { block: Extract<Block, { kind: "table" }>; nextIndex: number } {
  const align = parseTableSeparator(lines[startIndex + 1] ?? "") ?? [];
  const header = splitTableRow(lines[startIndex] ?? "");
  const rows: string[][] = [];
  let index = startIndex + 2;
  while (index < lines.length) {
    const rowLine = lines[index] ?? "";
    if (rowLine.trim() === "" || !rowLine.includes("|")) break;
    if (isBreakingBlock(index)) break;
    rows.push(splitTableRow(rowLine));
    index += 1;
  }
  return {
    block: { kind: "table", header, align, rows },
    nextIndex: index,
  };
}
