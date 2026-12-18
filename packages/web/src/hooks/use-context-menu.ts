import { useCallback, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";

export interface ContextMenuState<T> {
  position: { x: number; y: number };
  payload: T;
}

export function useContextMenu<T = undefined>() {
  const [menu, setMenu] = useState<ContextMenuState<T> | null>(null);

  const openAt = useCallback((event: ReactMouseEvent, payload?: T) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      position: { x: event.clientX, y: event.clientY },
      payload: payload as T,
    });
  }, []);

  const openFromElement = useCallback((element: HTMLElement, payload?: T) => {
    const rect = element.getBoundingClientRect();
    setMenu({
      position: { x: rect.right - 208, y: rect.bottom + 4 },
      payload: payload as T,
    });
  }, []);

  const close = useCallback(() => setMenu(null), []);

  return { menu, openAt, openFromElement, close };
}
