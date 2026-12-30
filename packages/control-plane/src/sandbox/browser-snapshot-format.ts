import type {
  SandboxBrowserA11yNode,
  SandboxBrowserSnapshotResult,
} from "@muse/shared";
import { SandboxRpcError } from "./client.js";

export const MAX_SNAPSHOT_TEXT_CHARS = 20_000;
export const MAX_SNAPSHOT_ELEMENTS = 500;

export function describeError(error: unknown): string {
  if (error instanceof SandboxRpcError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    const code =
      "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : null;
    return code ? `${code}: ${error.message}` : error.message;
  }
  return String(error);
}

export function flattenAccessibilityElements(
  nodes: readonly SandboxBrowserA11yNode[],
): Array<Record<string, unknown>> {
  const elements: Array<Record<string, unknown>> = [];
  for (const node of nodes) {
    if (node.ref) {
      elements.push({
        ref: node.ref,
        role: node.role,
        name: node.name,
        ...(node.value !== null ? { value: node.value } : {}),
        ...(Object.keys(node.states).length > 0 ? { states: node.states } : {}),
      });
    }
    if (node.children.length > 0) {
      elements.push(...flattenAccessibilityElements(node.children));
    }
  }
  return elements;
}

export function truncateSnapshotText(
  text: string,
  maxChars = MAX_SNAPSHOT_TEXT_CHARS,
): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n…[snapshot truncated]`;
}

export function truncateSnapshotElements<T>(
  elements: readonly T[],
  maxElements = MAX_SNAPSHOT_ELEMENTS,
): T[] {
  if (elements.length <= maxElements) return [...elements];
  return elements.slice(0, maxElements);
}

export function buildSnapshotPayload(
  result: SandboxBrowserSnapshotResult,
): Record<string, unknown> {
  const accessibility = result.accessibility;
  return {
    runId: result.runId,
    url: result.url,
    title: result.title,
    status: result.status,
    text: truncateSnapshotText(result.text),
    ...(accessibility
      ? {
          snapshot: truncateSnapshotText(accessibility.text),
          elements: truncateSnapshotElements(
            flattenAccessibilityElements(accessibility.nodes),
          ),
        }
      : {}),
  };
}

export function formatSnapshot(result: SandboxBrowserSnapshotResult): string {
  return JSON.stringify(buildSnapshotPayload(result), null, 2);
}
