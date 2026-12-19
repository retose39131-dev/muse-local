import { Eye, EyeOff } from "lucide-react";
import type { InputProps } from "./input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./input-group";

export interface PasswordInputProps
  extends Omit<InputProps, "type" | "value" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  show: boolean;
  onToggleShow: () => void;
  showLabel: string;
  hideLabel: string;
  toggleTestId?: string;
}

/**
 * Reusable password input with an accessible show/hide eye toggle.
 * Presentational only: visibility state and labels are owned by the caller.
 */
export function PasswordInput({
  value,
  onChange,
  show,
  onToggleShow,
  showLabel,
  hideLabel,
  toggleTestId,
  disabled,
  className,
  ...props
}: PasswordInputProps) {
  return (
    <InputGroup>
      <InputGroupInput
        {...props}
        disabled={disabled}
        type={show ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={className}
      />
      <InputGroupAddon>
        <button
          type="button"
          data-testid={toggleTestId}
          aria-label={show ? hideLabel : showLabel}
          aria-pressed={show}
          disabled={disabled}
          onClick={onToggleShow}
          className="inline-flex size-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-fill-secondary hover:text-text-primary disabled:pointer-events-none disabled:opacity-40"
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </InputGroupAddon>
    </InputGroup>
  );
}
