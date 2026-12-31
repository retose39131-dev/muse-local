import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

export interface ThreadWidgetsController {
  deletingWidgetId: string | null;
  deletingWidgetIds: ReadonlySet<string>;
  error: string | null;
  clearError: () => void;
  deleteWidget: (widgetId: string) => Promise<boolean>;
}

/**
 * Manages inline Chat Widget deletion, concurrent busy state, and error
 * reporting outside presentational chat views.
 */
export function useThreadWidgets(
  refresh?: () => Promise<void> | void,
): ThreadWidgetsController {
  const [deletingWidgetIds, setDeletingWidgetIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const pendingRef = useRef<Set<string>>(new Set());
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setError(null);
  }, [refresh]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const deleteWidget = useCallback(async (widgetId: string): Promise<boolean> => {
    if (!widgetId || pendingRef.current.has(widgetId)) return false;
    pendingRef.current.add(widgetId);
    setDeletingWidgetIds((current) => {
      const next = new Set(current);
      next.add(widgetId);
      return next;
    });
    setError(null);
    try {
      await api.deleteWidget(widgetId);
      if (!mountedRef.current) return false;
      await refreshRef.current?.();
      return true;
    } catch (caught) {
      if (mountedRef.current) {
        setError(errorMessage(caught, "Something went wrong"));
      }
      return false;
    } finally {
      pendingRef.current.delete(widgetId);
      if (mountedRef.current) {
        setDeletingWidgetIds((current) => {
          if (!current.has(widgetId)) return current;
          const next = new Set(current);
          next.delete(widgetId);
          return next;
        });
      }
    }
  }, []);

  const deletingWidgetId = deletingWidgetIds.values().next().value ?? null;
  return {
    deletingWidgetId,
    deletingWidgetIds,
    error,
    clearError,
    deleteWidget,
  };
}
