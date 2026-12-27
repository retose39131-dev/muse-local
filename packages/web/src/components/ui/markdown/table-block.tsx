import { Fragment, type ReactNode } from "react";
import type { Block } from "../../../lib/markdown/parse";
import { renderInline } from "./inline";

export function MarkdownTable({
  block,
  blockKey,
  trailing,
}: {
  block: Extract<Block, { kind: "table" }>;
  blockKey: string;
  trailing?: ReactNode;
}) {
  return (
<Fragment key={blockKey}>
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
                      {renderInline(cell, `${blockKey}-th-${cellIndex}`)}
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
                          `${blockKey}-td-${rowIndex}-${cellIndex}`,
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
}
