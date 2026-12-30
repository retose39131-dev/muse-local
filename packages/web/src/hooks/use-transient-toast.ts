import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_TOAST_DURATION_MS = 2200;

export interface TransientToastController {
  message: string | null;
  show: (text: string, durationMs?: number) => void;
  clear: () => void;
}

/**
 * Manages transient toast notice state and timer cleanup across views/containers.
 */
export function useTransientToast(
  defaultDurationMs = DEFAULT_TOAST_DURATION_MS,
): TransientToastController {
  const [message, setMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setMessage(null);
  }, []);

  const show = useCallback(
    (text: string, durationMs = defaultDurationMs) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      setMessage(text);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setMessage(null);
      }, durationMs);
    },
    [defaultDurationMs],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return { message, show, clear };
}
