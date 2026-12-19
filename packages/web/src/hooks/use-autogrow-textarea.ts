import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";

export interface UseAutogrowTextareaOptions {
  value: string;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  minHeight?: number;
  maxHeight?: number;
  maxViewportRatio?: number;
}

export function useAutogrowTextarea({
  value,
  inputRef,
  minHeight = 34,
  maxHeight = 128,
  maxViewportRatio = 0.4,
}: UseAutogrowTextareaOptions) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const composingRef = useRef(false);

  const setTextareaRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      internalRef.current = node;
      if (inputRef) inputRef.current = node;
    },
    [inputRef],
  );

  const resize = useCallback(() => {
    const textarea = internalRef.current;
    if (!textarea) return;

    const viewportHeight =
      window.visualViewport?.height ?? window.innerHeight;
    const viewportCap = Math.floor(viewportHeight * maxViewportRatio);
    const cap = Math.max(minHeight, Math.min(maxHeight, viewportCap));
    const previousScrollTop = textarea.scrollTop;
    const wasScrolledToBottom =
      previousScrollTop + textarea.clientHeight >= textarea.scrollHeight - 1;

    textarea.style.height = "auto";
    textarea.style.maxHeight = `${cap}px`;
    const contentHeight = textarea.scrollHeight;
    const nextHeight = Math.min(Math.max(contentHeight, minHeight), cap);
    const scrollable = contentHeight > cap;

    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = scrollable ? "auto" : "hidden";
    if (scrollable) {
      textarea.scrollTop = wasScrolledToBottom
        ? textarea.scrollHeight
        : previousScrollTop;
    }
  }, [minHeight, maxHeight, maxViewportRatio]);

  useLayoutEffect(() => {
    resize();
  }, [value, resize]);

  useEffect(() => {
    const handleViewportChange = () => resize();
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("orientationchange", handleViewportChange);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", handleViewportChange);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("orientationchange", handleViewportChange);
      viewport?.removeEventListener("resize", handleViewportChange);
    };
  }, [resize]);

  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);

  const onCompositionEnd = useCallback(() => {
    composingRef.current = false;
    resize();
  }, [resize]);

  return {
    textareaRef: setTextareaRef,
    composingRef,
    onCompositionStart,
    onCompositionEnd,
  };
}
