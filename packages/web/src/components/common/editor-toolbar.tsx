import {
  Bold,
  Italic,
  List,
  ListOrdered,
} from "lucide-react";
import { cn } from "../../lib/utils";

export interface EditorToolbarProps {
  onCommand: (command: string, argument?: string) => void;
  disabled?: boolean;
  testIdPrefix?: string;
  boldLabel: string;
  italicLabel: string;
  ulLabel: string;
  olLabel: string;
  className?: string;
}

export function EditorToolbar({
  onCommand,
  disabled = false,
  testIdPrefix = "document-toolbar",
  boldLabel,
  italicLabel,
  ulLabel,
  olLabel,
  className,
}: EditorToolbarProps) {
  const button =
    "inline-flex size-9 items-center justify-center rounded-8 text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated disabled:opacity-40";
  return (
    <div
      data-testid={testIdPrefix}
      className={cn("hidden items-center gap-0.5 sm:flex", className)}
    >
      <button
        type="button"
        data-testid={`${testIdPrefix}-bold`}
        aria-label={boldLabel}
        title={boldLabel}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onCommand("bold")}
        className={button}
      >
        <Bold className="size-[21px]" />
      </button>
      <button
        type="button"
        data-testid={`${testIdPrefix}-italic`}
        aria-label={italicLabel}
        title={italicLabel}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onCommand("italic")}
        className={button}
      >
        <Italic className="size-[21px]" />
      </button>
      <span className="mx-0.5 h-5 w-px bg-fill-divider" />
      {(["h1", "h2", "h3"] as const).map((level) => (
        <button
          key={level}
          type="button"
          data-testid={`${testIdPrefix}-${level}`}
          aria-label={level.toUpperCase()}
          title={level.toUpperCase()}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onCommand("formatBlock", level)}
          className={button}
        >
          <span className="text-caption-1 font-semibold!">
            {level.toUpperCase()}
          </span>
        </button>
      ))}
      <span className="mx-0.5 h-5 w-px bg-fill-divider" />
      <button
        type="button"
        data-testid={`${testIdPrefix}-ul`}
        aria-label={ulLabel}
        title={ulLabel}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onCommand("insertUnorderedList")}
        className={button}
      >
        <List className="size-[21px]" />
      </button>
      <button
        type="button"
        data-testid={`${testIdPrefix}-ol`}
        aria-label={olLabel}
        title={olLabel}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onCommand("insertOrderedList")}
        className={button}
      >
        <ListOrdered className="size-[21px]" />
      </button>
    </div>
  );
}
