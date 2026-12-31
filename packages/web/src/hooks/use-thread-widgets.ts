import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

export interface ThreadWidgetsController {
  deletingWidgetId: string | null;
  error: string | null;
  clearError: () => void;
  deleteWidget: (widgetId: string) => Promise<boolean>;
}

/**
 * Manages inline Chat Widget deletion, busy state, and localized error
 * reporting outside presentational chat views.
 */
export function useThreadWidgets(
  refresh?: () => Promise<void> | void,
): ThreadWidgetsController {
  const [deletingWidgetId, setDeletingWidgetId] = useState<string | null>(null);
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
    setDeletingWidgetId(widgetId);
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
        setDeletingWidgetId((current) => (current === widgetId ? null : current));
      }
    }
  }, []);

  return { deletingWidgetId, error, clearError, deleteWidget };
}
