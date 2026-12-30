import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "../button";
import { CodeBlock } from "../code-block";

export interface CodeFenceProps {
  code: string;
  language: string;
  copyLabel?: string;
  copiedLabel?: string;
}

function readDocumentLang(): string {
  return typeof document !== "undefined"
    ? document.documentElement.lang.trim().toLowerCase()
    : "";
}

function defaultCodeFenceLabels(lang: string): { copy: string; copied: string } {
  if (lang.startsWith("en")) {
    return { copy: "Copy", copied: "Copied" };
  }
  return { copy: "复制", copied: "已复制" };
}

export function CodeFence({
  code,
  language,
  copyLabel,
  copiedLabel,
}: CodeFenceProps) {
  const [copied, setCopied] = useState(false);
  const [docLang, setDocLang] = useState(readDocumentLang);
  const timerRef = useRef<number | null>(null);
  const defaults = defaultCodeFenceLabels(docLang);
  const resolvedCopyLabel = copyLabel ?? defaults.copy;
  const resolvedCopiedLabel = copiedLabel ?? defaults.copied;

  useEffect(() => {
    if (copyLabel !== undefined && copiedLabel !== undefined) return;
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
      return;
    }
    setDocLang(readDocumentLang());
    const observer = new MutationObserver(() => {
      setDocLang(readDocumentLang());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["lang"],
    });
    return () => observer.disconnect();
  }, [copyLabel, copiedLabel]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard
      .writeText(code)
      .then(() => {
        setCopied(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => undefined);
  };

  return (
    <div
      data-testid="markdown-code-fence"
      className="overflow-hidden rounded-16 border border-fill-divider bg-fill-code-block"
    >
      <div className="flex items-center gap-2 border-b border-fill-divider px-3 py-1.5">
        <span
          data-testid="markdown-code-language"
          className="rounded-full bg-fill-secondary px-2 py-0.5 font-mono text-caption-1 text-text-secondary"
        >
          {language || "text"}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="markdown-code-copy"
          aria-label={copied ? resolvedCopiedLabel : resolvedCopyLabel}
          onClick={handleCopy}
          className="ml-auto h-7 rounded-full px-2 text-caption-1"
        >
          {copied ? (
            <Check data-icon="inline-start" aria-hidden />
          ) : (
            <Copy data-icon="inline-start" aria-hidden />
          )}
          <span>{copied ? resolvedCopiedLabel : resolvedCopyLabel}</span>
        </Button>
      </div>
      <CodeBlock
        code={code}
        language={language}
        testId="markdown-code-block"
      />
    </div>
  );
}
