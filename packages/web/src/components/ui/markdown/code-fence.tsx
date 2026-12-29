import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { Button } from "../button";
import { CodeBlock } from "../code-block";

export function CodeFence({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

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
          aria-label={copied ? t("Copied") : t("Copy")}
          onClick={handleCopy}
          className="ml-auto h-7 rounded-full px-2 text-caption-1"
        >
          {copied ? (
            <Check data-icon="inline-start" aria-hidden />
          ) : (
            <Copy data-icon="inline-start" aria-hidden />
          )}
          <span>{copied ? t("Copied") : t("Copy")}</span>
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
