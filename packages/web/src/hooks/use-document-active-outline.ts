import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  focusSourceOutlineHeading,
  focusVisualOutlineHeading,
  resolveActiveSourceOutlineHeadingId,
  resolveActiveVisualOutlineHeadingId,
} from "../lib/document-outline-navigation";
import type { MarkdownHeadingItem } from "../lib/markdown-outline";

const SELECTION_SCROLL_LOCK_MS = 700;

export interface UseDocumentActiveOutlineOptions {
  outline: MarkdownHeadingItem[];
  value: string;
  showSource: boolean;
  visualRevision: number;
  surfaceRef: RefObject<HTMLDivElement | null>;
  sourceRef: RefObject<HTMLTextAreaElement | null>;
  onAfterSelect?: () => void;
}

/**
 * Tracks the active Markdown outline heading across visual and source modes
 * without re-binding listeners on prose keystrokes or letting programmatic
 * smooth scrolling overwrite an explicitly selected heading.
 */
export function useDocumentActiveOutline({
  outline,
  value,
  showSource,
  visualRevision,
  surfaceRef,
  sourceRef,
  onAfterSelect,
}: UseDocumentActiveOutlineOptions) {
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const outlineRef = useRef(outline);
  outlineRef.current = outline;
  const lockUntilRef = useRef(0);

  const outlineSignature = useMemo(
    () => outline.map((heading) => `${heading.id}:${heading.line}`).join("|"),
    [outline],
  );

  const resolvedActiveHeadingId = outline.some(
    (heading) => heading.id === activeHeadingId,
  )
    ? activeHeadingId
    : (outline[0]?.id ?? null);

  useEffect(() => {
    let rafId: number | null = null;
    const resolveAndUpdate = (force = false) => {
      if (!force && Date.now() < lockUntilRef.current) return;
      const currentOutline = outlineRef.current;
      if (currentOutline.length === 0) {
        setActiveHeadingId(null);
        return;
      }
      const next = showSource
        ? sourceRef.current &&
          resolveActiveSourceOutlineHeadingId(sourceRef.current, currentOutline)
        : surfaceRef.current &&
          resolveActiveVisualOutlineHeadingId(surfaceRef.current, currentOutline);
      if (next) setActiveHeadingId(next);
    };

    const isRelevantScrollTarget = (target: EventTarget | null): boolean => {
      if (showSource) return target === sourceRef.current;
      if (target === window || target === document || target === document.documentElement) {
        return true;
      }
      if (!(target instanceof Node)) return false;
      const surface = surfaceRef.current;
      return Boolean(surface && (target === surface || target.contains(surface)));
    };

    const scheduleUpdate = (event?: Event) => {
      if (event && !isRelevantScrollTarget(event.target)) return;
      if (Date.now() < lockUntilRef.current) return;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        resolveAndUpdate(false);
      });
    };

    resolveAndUpdate(false);
    window.addEventListener("scroll", scheduleUpdate, true);
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleUpdate, true);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [outlineSignature, showSource, visualRevision, sourceRef, surfaceRef]);

  const selectOutlineHeading = useCallback(
    (heading: MarkdownHeadingItem) => {
      onAfterSelect?.();
      lockUntilRef.current = Date.now() + SELECTION_SCROLL_LOCK_MS;
      setActiveHeadingId(heading.id);
      if (showSource) {
        if (sourceRef.current) {
          focusSourceOutlineHeading(sourceRef.current, value, heading);
        }
        return;
      }
      if (surfaceRef.current) {
        focusVisualOutlineHeading(surfaceRef.current, outlineRef.current, heading);
      }
    },
    [onAfterSelect, showSource, sourceRef, surfaceRef, value],
  );

  return {
    activeHeadingId: resolvedActiveHeadingId,
    selectOutlineHeading,
  };
}
