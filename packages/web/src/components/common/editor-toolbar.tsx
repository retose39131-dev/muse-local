import type { MouseEvent } from "react";
import {
  Bold,
  Code,
  Italic,
  List,
  ListOrdered,
  Quote,
  SeparatorHorizontal,
  SquareCode,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { IconButton } from "../ui/icon-button";
import { Separator } from "../ui/separator";

export interface EditorToolbarProps {
  onCommand: (command: string, argument?: string) => void;
  disabled?: boolean;
  testIdPrefix?: string;
  boldLabel: string;
  italicLabel: string;
  ulLabel: string;
  olLabel: string;
  quoteLabel: string;
  codeLabel: string;
  codeBlockLabel: string;
  hrLabel: string;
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
  quoteLabel,
  codeLabel,
  codeBlockLabel,
  hrLabel,
  className,
}: EditorToolbarProps) {
  const buttonClass =
    "rounded-8 text-text-primary hover:bg-fill-secondary-elevated";
  const textButton =
    "inline-flex size-9 items-center justify-center rounded-8 text-text-primary transition-colors duration-150 hover:bg-fill-secondary-elevated disabled:opacity-40";
  const preventSelectionLoss = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
  };
  return (
    <div
      data-testid={testIdPrefix}
      className={cn("hidden items-center gap-0.5 sm:flex", className)}
    >
      <IconButton
        icon={Bold}
        label={boldLabel}
        size={36}
        testId={`${testIdPrefix}-bold`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("bold")}
      />
      <IconButton
        icon={Italic}
        label={italicLabel}
        size={36}
        testId={`${testIdPrefix}-italic`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("italic")}
      />
      <Separator
        orientation="vertical"
        className="mx-0.5 h-5 self-center"
      />
      {(["h1", "h2", "h3"] as const).map((level) => (
        <button
          key={level}
          type="button"
          data-testid={`${testIdPrefix}-${level}`}
          aria-label={level.toUpperCase()}
          title={level.toUpperCase()}
          disabled={disabled}
          onMouseDown={preventSelectionLoss}
          onClick={() => onCommand("formatBlock", level)}
          className={textButton}
        >
          <span className="text-caption-1 font-semibold!">
            {level.toUpperCase()}
          </span>
        </button>
      ))}
      <Separator
        orientation="vertical"
        className="mx-0.5 h-5 self-center"
      />
      <IconButton
        icon={List}
        label={ulLabel}
        size={36}
        testId={`${testIdPrefix}-ul`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("insertUnorderedList")}
      />
      <IconButton
        icon={ListOrdered}
        label={olLabel}
        size={36}
        testId={`${testIdPrefix}-ol`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("insertOrderedList")}
      />
      <Separator
        orientation="vertical"
        className="mx-0.5 h-5 self-center"
      />
      <IconButton
        icon={Quote}
        label={quoteLabel}
        size={36}
        testId={`${testIdPrefix}-quote`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("formatBlock", "blockquote")}
      />
      <IconButton
        icon={Code}
        label={codeLabel}
        size={36}
        testId={`${testIdPrefix}-code`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("inlineCode")}
      />
      <IconButton
        icon={SquareCode}
        label={codeBlockLabel}
        size={36}
        testId={`${testIdPrefix}-codeBlock`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("insertCodeBlock")}
      />
      <IconButton
        icon={SeparatorHorizontal}
        label={hrLabel}
        size={36}
        testId={`${testIdPrefix}-hr`}
        disabled={disabled}
        className={buttonClass}
        onMouseDown={preventSelectionLoss}
        onClick={() => onCommand("insertHorizontalRule")}
      />
    </div>
  );
}
