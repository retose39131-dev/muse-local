import type { ComponentType } from "react";
import { ChevronRight } from "lucide-react";

export interface GoalCategoryRowProps {
  category: string;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  onClick: () => void;
}

export function GoalCategoryRow({
  category,
  label,
  icon: Icon,
  onClick,
}: GoalCategoryRowProps) {
  return (
    <button
      type="button"
      data-testid={`goal-category-${category}`}
      onClick={onClick}
      className="flex h-[52px] w-full items-center gap-3 rounded-12 px-2 text-left transition-colors duration-150 hover:bg-fill-secondary"
    >
      <Icon className="size-5 shrink-0 text-text-secondary" strokeWidth={1.6} />
      <span className="min-w-0 flex-1 text-body-medium-muse text-text-primary">
        {label}
      </span>
      <ChevronRight className="size-4 shrink-0 text-text-tertiary" />
    </button>
  );
}
