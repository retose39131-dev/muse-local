import { useEffect, useState } from "react";
import { api } from "../lib/api";

/**
 * Polls the authenticated lightweight browser thumbnail endpoint while the
 * floating browser pill is visible.
 */
export function useBrowserThumbnail(
  runId: string | null | undefined,
  enabled: boolean,
  intervalMs = 3_000,
) {
  const [nonce, setNonce] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [runId]);

  useEffect(() => {
    if (!enabled) return;
    setNonce((value) => value + 1);
    const timer = setInterval(() => {
      setNonce((value) => value + 1);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [enabled, intervalMs, runId]);

  return {
    src: api.browserThumbnailUrl(runId ?? undefined, nonce),
    failed,
    onError: () => setFailed(true),
  };
}
