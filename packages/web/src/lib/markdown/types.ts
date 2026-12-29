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
