import { useEffect } from "react";

export function useStopStreamingEvent(onStopStreaming: () => void | Promise<void>) {
  useEffect(() => {
    const handleStop = () => {
      void onStopStreaming();
    };
    window.addEventListener("muse-stop-streaming", handleStop);
    return () => window.removeEventListener("muse-stop-streaming", handleStop);
  }, [onStopStreaming]);
}
