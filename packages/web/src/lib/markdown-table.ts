export type TableAlignment = "left" | "center" | "right" | null;

export function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  let escaped = false;
  for (const char of trimmed) {
    if (escaped) {
      if (char === "|") current += "|";
      else {
        current += "\\";
        current += char;
      }
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (escaped) current += "\\";
  cells.push(current.trim());
  return cells;
}

export function isTableSeparator(line: string): boolean {
  if (!line.includes("-")) return false;
  const cells = splitTableCells(line);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()))
  );
}

export function parseTableAlignment(cell: string): TableAlignment {
  const trimmed = cell.trim();
  if (!/^:?-{3,}:?$/.test(trimmed)) return null;
  const left = trimmed.startsWith(":");
  const right = trimmed.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

export function alignmentMarker(alignment: TableAlignment): string {
  if (alignment === "right") return "---:";
  if (alignment === "center") return ":---:";
  if (alignment === "left") return ":---";
  return "---";
}

export function isTableStart(lines: string[], cursor: number): boolean {
  const header = lines[cursor] ?? "";
  const separator = lines[cursor + 1] ?? "";
  if (!header.includes("|")) return false;
  return isTableSeparator(separator);
}

export function renderTable(
  headerLine: string,
  separatorLine: string,
  bodyLines: string[],
  renderInline: (text: string) => string,
): string {
  const headerCells = splitTableCells(headerLine);
  const separators = splitTableCells(separatorLine);
  const alignments = separators.map(parseTableAlignment);
  const headerHtml = headerCells
    .map((cell, index) => {
      const align = alignments[index];
      return `<th${align ? ` align="${align}"` : ""}>${renderInline(cell)}</th>`;
    })
    .join("");
  const bodyHtml = bodyLines
    .map((line) => {
      const cells = splitTableCells(line);
      const columns = Math.max(headerCells.length, cells.length);
      const row = Array.from({ length: columns }, (_, index) => {
        const align = alignments[index];
        return `<td${align ? ` align="${align}"` : ""}>${renderInline(cells[index] ?? "")}</td>`;
      }).join("");
      return `<tr>${row}</tr>`;
    })
    .join("");
  return `<table><thead><tr>${headerHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
}
