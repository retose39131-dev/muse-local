/**
 * Returns non-empty selected text only when both endpoints of the active
 * browser selection lie inside the given container element.
 */
export function selectedTextWithin(container: HTMLElement | null): string {
  if (!container || typeof window === "undefined") return "";
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return "";
  }
  const anchor = selection.anchorNode;
  const focus = selection.focusNode;
  if (!anchor || !focus || !container.contains(anchor) || !container.contains(focus)) {
    return "";
  }
  return selection.toString().trim();
}
