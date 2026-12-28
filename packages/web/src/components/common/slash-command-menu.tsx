import {
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";

export interface SlashCommandMenuEntry {
  name: string;
  command: string;
  argsHint?: string;
  description: string;
  categoryLabel: string;
  categoryTone?: "neutral" | "accent";
}

export interface SlashCommandMenuProps {
  open: boolean;
  items: readonly SlashCommandMenuEntry[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onHover?: (index: number) => void;
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

/**
 * Presentational slash-command palette that floats above the chat composer.
 * Callers own filtering, highlight state and command execution.
 */
export function SlashCommandMenu({
  open,
  items,
  activeIndex,
  onSelect,
  onHover,
  ariaLabel,
  testId = "slash-command-menu",
  className,
}: SlashCommandMenuProps) {
  const isVisible = open && items.length > 0;
  const pointerMovedRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastHoveredIndexRef = useRef<number | null>(null);

  const prevItemCountRef = useRef(items.length);

  useLayoutEffect(() => {
    pointerMovedRef.current = false;
    lastPointerRef.current = null;
    lastHoveredIndexRef.current = null;
    prevItemCountRef.current = items.length;
  }, [isVisible]);

  useLayoutEffect(() => {
    const itemCountChanged = prevItemCountRef.current !== items.length;
    prevItemCountRef.current = items.length;
    const externalActiveChange =
      lastHoveredIndexRef.current !== activeIndex;
    if (itemCountChanged || externalActiveChange) {
      pointerMovedRef.current = false;
      lastHoveredIndexRef.current = null;
    }
  }, [activeIndex, items.length]);

  const recordPointerMove = (
    event: PointerEvent<HTMLElement> | MouseEvent<HTMLElement>,
  ): boolean => {
    if ("pointerType" in event && event.pointerType === "touch") {
      return false;
    }
    if (pointerMovedRef.current) return true;
    const { clientX, clientY } = event;
    const movementX = event.nativeEvent.movementX ?? 0;
    const movementY = event.nativeEvent.movementY ?? 0;
    const hasDelta = movementX !== 0 || movementY !== 0;
    const prev = lastPointerRef.current;
    const hasDistinctCoords =
      prev !== null && (prev.x !== clientX || prev.y !== clientY);
    lastPointerRef.current = { x: clientX, y: clientY };
    if (hasDelta || hasDistinctCoords) {
      pointerMovedRef.current = true;
      return true;
    }
    return false;
  };

  const notifyHover = (index: number) => {
    if (!pointerMovedRef.current || lastHoveredIndexRef.current === index) {
      return;
    }
    lastHoveredIndexRef.current = index;
    onHover?.(index);
  };

  const handleItemPointerMove = (
    index: number,
    event: PointerEvent<HTMLButtonElement> | MouseEvent<HTMLButtonElement>,
  ) => {
    if (recordPointerMove(event)) {
      notifyHover(index);
    }
  };

  if (!isVisible) return null;
  return (
    <div
      data-testid={testId}
      role="listbox"
      aria-label={ariaLabel}
      onPointerMove={recordPointerMove}
      onMouseMove={recordPointerMove}
      className={cn(
        "absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-16 border border-fill-divider bg-fill-primary/95 p-1.5 text-text-primary shadow-elevation-3 backdrop-blur-[36px]",
        className,
      )}
    >
      {items.map((item, index) => {
        const active = index === activeIndex;
        return (
          <button
            key={item.name}
            type="button"
            role="option"
            aria-selected={active}
            data-testid="slash-command-item"
            data-command={item.command}
            data-active={active ? "true" : "false"}
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={(event) => handleItemPointerMove(index, event)}
            onMouseMove={(event) => handleItemPointerMove(index, event)}
            onMouseEnter={() => notifyHover(index)}
            onClick={() => onSelect(index)}
            className={cn(
              "flex min-h-10 w-full items-center gap-3 rounded-12 px-3 py-2 text-left transition-colors duration-150",
              active
                ? "bg-fill-secondary-elevated"
                : "hover:bg-fill-secondary",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-mono text-[13px] font-medium text-text-primary">
                {item.command}
                {item.argsHint ? (
                  <span className="font-normal text-text-tertiary">
                    {" "}
                    {item.argsHint}
                  </span>
                ) : null}
              </span>
              <span className="truncate text-caption-1 text-text-secondary">
                {item.description}
              </span>
            </span>
            <Badge
              tone={item.categoryTone ?? "neutral"}
              size="sm"
              className="shrink-0"
            >
              {item.categoryLabel}
            </Badge>
          </button>
        );
      })}
    </div>
  );
}
