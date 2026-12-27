import { useI18n } from "../../lib/i18n";

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const source = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? "";
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entries) => entries.some((entry) => entry.length > 0));
}

export function CsvPreview({ text }: { text: string }) {
  const { t } = useI18n();
  const rows = parseCsvRows(text);
  if (rows.length === 0) {
    return <p className="text-xs text-text-tertiary">{t("This CSV file has no rows.")}</p>;
  }
  const [header, ...body] = rows;
  return (
    <div className="muse-scrollbar max-h-[60vh] overflow-auto rounded-xl border border-fill-divider">
      <table
        data-testid="artifact-preview-csv-table"
        className="w-full border-collapse text-left text-[12px]"
      >
        <thead className="bg-fill-secondary">
          <tr>
            {(header ?? []).map((cell, cellIndex) => (
              <th
                key={cellIndex}
                scope="col"
                className="whitespace-nowrap border-b border-fill-divider px-3 py-2 font-semibold text-text-secondary"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-fill-divider">
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {(header ?? []).map((_, cellIndex) => (
                <td key={cellIndex} className="px-3 py-1.5 text-text-secondary">
                  {row[cellIndex] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
