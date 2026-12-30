import { Heart } from "lucide-react";
import { cn } from "../../lib/utils";

export interface IdentityGradientCardProps {
  variant: "soul" | "memory";
  title: string;
  subtitle: string;
  dateLabel: string;
  testId?: string;
  onClick?: () => void;
  className?: string;
}

export function IdentityGradientCard({
  variant,
  title,
  subtitle,
  dateLabel,
  testId,
  onClick,
  className,
}: IdentityGradientCardProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "relative flex aspect-square w-full min-w-0 max-w-full flex-col overflow-hidden rounded-[24px] p-3.5 text-left text-white transition-transform duration-150 hover:-translate-y-0.5",
        variant === "soul" ? "identity-gradient-soul" : "identity-gradient-memory",
        className,
      )}
    >
      <span className="relative z-10 text-[16px] font-semibold leading-[22px]">
        {title}
      </span>
      <span className="relative z-10 mt-0.5 text-caption-1 text-white/75">
        {subtitle}
      </span>
      <span className="relative z-10 mt-auto flex items-center justify-between text-caption-1 font-medium text-white/85">
        <span>{dateLabel}</span>
        <Heart className="size-4 fill-white/65 text-white/65" aria-hidden />
      </span>
    </button>
  );
}
