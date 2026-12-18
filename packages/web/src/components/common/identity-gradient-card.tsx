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
        "relative flex aspect-[3/4] w-full flex-col overflow-hidden rounded-[24px] p-3.5 text-left text-white transition-transform duration-150 hover:-translate-y-0.5",
        variant === "soul"
          ? "bg-[linear-gradient(155deg,#e2565f_0%,#bf2638_48%,#7d1624_100%)]"
          : "bg-[linear-gradient(155deg,#4e7cf0_0%,#3c41c4_48%,#283084_100%)]",
        className,
      )}
    >
      <span className="text-[16px] font-semibold leading-[22px]">{title}</span>
      <span className="mt-0.5 text-caption-1 text-white/70">{subtitle}</span>
      <span className="mt-auto flex items-center justify-between text-caption-1 font-medium text-white/85">
        <span>{dateLabel}</span>
        <Heart className="size-4 fill-white/90 text-white/90" aria-hidden />
      </span>
    </button>
  );
}
