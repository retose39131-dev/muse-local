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

function visibleNodeText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as HTMLElement;
  if (element.tagName.toLowerCase() === "img") {
    return element.getAttribute("alt") ?? "";
  }
  return [...element.childNodes].map(visibleNodeText).join("");
}

function headingVisibleText(element: HTMLElement): string {
  return visibleNodeText(element).replace(/\s+/g, " ").trim();
}

/**
 * Scrolls to and focuses the heading element in the visual editor that matches
 * the selected outline item. Duplicate titles resolve by exact-text `occurrence`.
 */
export function focusVisualOutlineHeading(
  surface: HTMLElement,
  outline: MarkdownHeadingItem[],
  heading: MarkdownHeadingItem,
): HTMLElement | null {
  const headings = [...surface.querySelectorAll<HTMLElement>("h1,h2,h3")].filter(
    (element) => !element.closest("blockquote"),
  );
  const sameText = headings.filter(
    (element) => headingVisibleText(element) === heading.text,
  );
  const outlineIndex = outline.findIndex((item) => item.id === heading.id);
  const textOccurrence =
    outlineIndex >= 0
      ? outline
          .slice(0, outlineIndex)
          .filter((item) => item.text === heading.text).length
      : heading.occurrence;
  const target =
    sameText[textOccurrence] ??
    (outlineIndex >= 0 ? headings[outlineIndex] : undefined) ??
    null;
  if (!target) return null;
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.scrollIntoView?.({ behavior: "smooth", block: "start" });
  target.focus({ preventScroll: true });
  return target;
}

/**
 * Resolves the active outline heading from the visual editor's scroll
 * position. Headings above the reading threshold make the last one active.
 */
export function resolveActiveVisualOutlineHeadingId(
  surface: HTMLElement,
  outline: MarkdownHeadingItem[],
  threshold = 120,
): string | null {
  if (outline.length === 0) return null;
  const headings = [...surface.querySelectorAll<HTMLElement>("h1,h2,h3")].filter(
    (element) => !element.closest("blockquote"),
  );
  if (headings.length === 0) return outline[0]?.id ?? null;
  const rects = headings.map((heading) => heading.getBoundingClientRect());
  if (!rects.some((rect) => rect.top !== 0 || rect.height !== 0)) {
    return outline[0]?.id ?? null;
  }
  let activeIndex = 0;
  rects.forEach((rect, index) => {
    if (rect.top <= threshold) activeIndex = index;
  });
  return outline[activeIndex]?.id ?? outline[0]?.id ?? null;
}

/**
 * Resolves the active outline heading from the source textarea scroll line.
 * Aligns its focal line with `focusSourceOutlineHeading` (1/3 viewport offset
 * when scrolled) so programmatic jumps never invert to an earlier heading.
 */
export function resolveActiveSourceOutlineHeadingId(
  textarea: HTMLTextAreaElement,
  outline: MarkdownHeadingItem[],
): string | null {
  if (outline.length === 0) return null;
  const lineHeight =
    Number.parseFloat(getComputedStyle(textarea).lineHeight) || 24;
  const focalOffset =
    textarea.scrollTop > 0 ? textarea.clientHeight / 3 : 0;
  const currentLine =
    Math.floor((textarea.scrollTop + focalOffset + lineHeight * 0.5) / lineHeight) +
    1;
  let active = outline[0]!;
  for (const heading of outline) {
    if (heading.line <= currentLine) active = heading;
    else break;
  }
  return active.id;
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
