import { useEffect, useRef, useState, type FormEvent } from "react";
import type RFBType from "@novnc/novnc";
import type { BrowserStateDto } from "@muse/shared";
import { browserIsAvailable } from "../lib/browser-activity";

type VncStatus = "connecting" | "connected" | "disconnected" | "unavailable";

export function useLiveBrowser(browser: BrowserStateDto | null) {
  const targetRef = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<RFBType | null>(null);
  const [vncStatus, setVncStatus] = useState<VncStatus>(
    browserIsAvailable(browser) ? "connecting" : "unavailable",
  );
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [imeText, setImeText] = useState("");
  const locked = browser?.takeoverLocked ?? false;
  const vncPath = browser?.vncPath ?? "/api/browser/vnc";
  const browserAvailable = browserIsAvailable(browser);

  useEffect(() => {
    const target = targetRef.current;
    if (!browserAvailable) {
      setVncStatus("unavailable");
      if (target) target.innerHTML = "";
      const existing = rfbRef.current;
      rfbRef.current = null;
      if (existing) {
        try {
          existing.disconnect();
        } catch {
          // Ignore disconnect failures while unavailable.
        }
      }
      return;
    }
    if (!target) return;
    let cancelled = false;
    setVncStatus("connecting");
    target.innerHTML = "";
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const url = `${protocol}://${window.location.host}${vncPath}`;

    void import("@novnc/novnc")
      .then(({ default: RFB }) => {
        if (cancelled) return;
        const rfb = new RFB(target, url, {
          credentials: {},
          wsProtocols: ["binary"],
        });
        rfb.viewOnly = !locked;
        rfb.scaleViewport = true;
        rfb.resizeSession = false;
        rfb.focusOnClick = true;
        rfb.addEventListener("connect", () => {
          if (!cancelled) setVncStatus("connected");
        });
        rfb.addEventListener("disconnect", () => {
          if (!cancelled) setVncStatus("disconnected");
        });
        rfb.addEventListener("securityfailure", () => {
          if (!cancelled) setVncStatus("disconnected");
        });
        rfbRef.current = rfb;
      })
      .catch(() => {
        if (!cancelled) setVncStatus("disconnected");
      });

    return () => {
      cancelled = true;
      const rfb = rfbRef.current;
      rfbRef.current = null;
      if (rfb) {
        try {
          rfb.disconnect();
        } catch {
          // Ignore disconnect failures while unmounting.
        }
      }
    };
    // Reconnect when availability, panel path or explicit retry changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vncPath, reconnectNonce, browserAvailable]);

  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.viewOnly = !locked;
    }
  }, [locked]);

  const handleImeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = imeText.trim();
    if (!text || !locked) return;
    try {
      rfbRef.current?.clipboardPasteFrom(text);
      setImeText("");
    } catch {
      // Ignore clipboard relay failures if VNC is still connecting.
    }
  };

  const reconnect = () => setReconnectNonce((value) => value + 1);

  return {
    targetRef,
    vncStatus,
    locked,
    imeText,
    setImeText,
    handleImeSubmit,
    reconnect,
  };
}
