import { cn } from "../../lib/utils";

export interface CodeBlockProps {
  code: string;
  language?: string;
  testId?: string;
  className?: string;
}

export function CodeBlock({
  code,
  language,
  testId,
  className,
}: CodeBlockProps) {
  return (
    <pre
      data-testid={testId}
      data-language={language}
      className={cn(
        "muse-scrollbar max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-12 bg-fill-code-block p-3 font-mono text-footnote leading-5 text-text-primary",
        className,
      )}
    >
      {code}
    </pre>
  );
}
