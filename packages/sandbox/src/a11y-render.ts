import type { SandboxBrowserA11yNode } from "@muse/shared";

function escapeText(value: string): string {
  const singleLine = value.replace(/\s+/g, " ").trim();
  const clipped =
    singleLine.length > 300 ? `${singleLine.slice(0, 299)}…` : singleLine;
  return clipped.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function renderNode(node: SandboxBrowserA11yNode, depth: number): string[] {
  const indent = "  ".repeat(depth);
  const parts: string[] = [node.role];
  if (node.name) parts.push(`"${escapeText(node.name)}"`);
  for (const [key, value] of Object.entries(node.states)) {
    if (value === false) continue;
    if (value === true) parts.push(key);
    else parts.push(`${key}=${value}`);
  }
  if (node.ref) parts.push(`[ref=${node.ref}]`);
  let line = `${indent}- ${parts.join(" ")}`;
  if (node.role === "text") {
    line = `${indent}- text: ${escapeText(node.value ?? "")}`;
  } else if (node.value !== null && node.value.length > 0) {
    line += `: ${escapeText(node.value)}`;
  }
  if (node.children.length > 0) line += ":";
  const lines = [line];
  for (const child of node.children) {
    lines.push(...renderNode(child, depth + 1));
  }
  return lines;
}

export function renderAccessibilityTree(
  nodes: readonly SandboxBrowserA11yNode[],
): string {
  return nodes.flatMap((node) => renderNode(node, 0)).join("\n");
}
