import type { MarkdownHeadingItem } from "./markdown-outline";

function normalizedLines(markdown: string): { lines: string[]; starts: number[] } {
  const normalized = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  return { lines, starts };
}

/**
 * Scrolls to and focuses the heading element in the visual editor that matches
 * the selected outline item. Duplicate titles resolve by `occurrence`.
 */
export function focusVisualOutlineHeading(
  surface: HTMLElement,
  outline: MarkdownHeadingItem[],
  heading: MarkdownHeadingItem,
): HTMLElement | null {
  const headings = [...surface.querySelectorAll<HTMLElement>("h1,h2,h3")];
  const sameText = headings.filter(
    (element) => (element.textContent ?? "").trim() === heading.text,
  );
  const outlineIndex = outline.findIndex((item) => item.id === heading.id);
  const target =
    sameText[heading.occurrence] ??
    (outlineIndex >= 0 ? headings[outlineIndex] : undefined) ??
    null;
  if (!target) return null;
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.scrollIntoView?.({ behavior: "smooth", block: "start" });
  target.focus({ preventScroll: true });
  return target;
}

/**
 * Moves the source-mode textarea selection to the heading's line and scrolls
 * the line into view.
 */
export function focusSourceOutlineHeading(
  textarea: HTMLTextAreaElement,
  markdown: string,
  heading: MarkdownHeadingItem,
): void {
  const { lines, starts } = normalizedLines(markdown);
  const lineIndex = Math.max(0, Math.min(lines.length - 1, heading.line - 1));
  const line = lines[lineIndex] ?? "";
  const start = Math.min(starts[lineIndex] ?? 0, textarea.value.length);
  const end = Math.min(start + line.length, textarea.value.length);
  textarea.focus();
  textarea.setSelectionRange(start, end);
  const lineHeight =
    Number.parseFloat(getComputedStyle(textarea).lineHeight) || 24;
  textarea.scrollTop = Math.max(
    0,
    lineIndex * lineHeight - textarea.clientHeight / 3,
  );
}
