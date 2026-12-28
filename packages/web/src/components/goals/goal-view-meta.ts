import {
  Briefcase,
  CircleCheck,
  DollarSign,
  Heart,
  Laptop,
  Palette,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  GOAL_CATEGORIES,
  type GoalCategory,
  type GoalDto,
} from "@muse/shared";
import { localeCode, type Locale, type Translate } from "../../lib/i18n";
import type { GoalCreateDialogProps } from "../common/goal-create-dialog";
import type {
  GoalQuickStartLabels,
  GoalQuickStartValues,
} from "../common/goal-quick-start-dialog";
import type { FloatingMenuItem } from "../ui/floating-menu";

export interface GoalCategoryMeta {
  label: string;
  icon: LucideIcon;
}

export const GOAL_CATEGORY_META: Record<GoalCategory, GoalCategoryMeta> = {
  health: { label: "Health", icon: Heart },
  relationships: { label: "Relationships", icon: Users },
  finance: { label: "Finance", icon: DollarSign },
  career: { label: "Career", icon: Briefcase },
  interests: { label: "Interests", icon: Palette },
  productivity: { label: "Productivity", icon: Laptop },
  other: { label: "Something else", icon: CircleCheck },
};

export function emptyGoalQuickForm(): GoalQuickStartValues {
  return { title: "", description: "", checkInCron: "" };
}

export function formatGoalCheckIn(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(localeCode(locale), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function goalCategoryLabel(
  t: Translate,
  category: GoalCategory,
): string {
  const meta = GOAL_CATEGORY_META[category] ?? GOAL_CATEGORY_META.other;
  return t(meta.label);
}

export function buildGoalCategoryOptions(t: Translate) {
  return GOAL_CATEGORIES.map((category) => ({
    value: category,
    label: goalCategoryLabel(t, category),
  }));
}

export function buildGoalPrompt(t: Translate, title: string): string {
  return t("Help me make progress on my goal: {title}", { title });
}

export function buildGoalQuickStartTitle(
  t: Translate,
  category: GoalCategory | null,
): string {
  if (!category) return t("Create a goal");
  return t("Create {category} goal", {
    category: goalCategoryLabel(t, category),
  });
}

export function buildGoalCreateLabels(
  t: Translate,
  editing: boolean,
): GoalCreateDialogProps["labels"] {
  return {
    title: t(editing ? "Edit goal" : "Create a goal"),
    close: t("Close"),
    goalTitle: t("Goal title"),
    goalTitlePlaceholder: t("e.g. Weekly family meal planning"),
    description: t("Description"),
    descriptionPlaceholder: t(
      "Tell me what you're after and I'll build a plan that evolves with you.",
    ),
    type: t("Type"),
    tracking: t("Tracking"),
    longTerm: t("Long-term goal"),
    category: t("Category"),
    checkInCron: t("Check-in cron"),
    linkedRoutine: t("Linked Routine"),
    none: t("None"),
    createRoutine: t("Also create a tracking Routine"),
    submit: t(editing ? "Save changes" : "Create goal"),
    cancel: t("Cancel"),
  };
}

export function buildGoalQuickStartLabels(
  t: Translate,
): GoalQuickStartLabels {
  return {
    close: t("Close"),
    prompt: t("Tell me what you want to achieve and I'll start right away."),
    goalTitle: t("Goal title"),
    goalTitlePlaceholder: t("e.g. Weekly family meal planning"),
    description: t("Description"),
    descriptionPlaceholder: t(
      "Tell me what you're after and I'll build a plan that evolves with you.",
    ),
    checkInCron: t("Check-in cron"),
    checkInCronPlaceholder: "0 9 * * 1",
    advanced: t("Advanced plan & Cron"),
    advancedHide: t("Hide advanced plan & Cron"),
    start: t("Start now"),
    cancel: t("Cancel"),
  };
}

export function buildGoalMenuItems(
  t: Translate,
  goal: GoalDto,
): FloatingMenuItem[] {
  const items: FloatingMenuItem[] = [
    {
      id: "edit",
      label: t("Edit goal"),
      testId: "goal-menu-edit",
    },
  ];
  if (goal.status !== "completed") {
    items.push({
      id: "pause",
      label: t(goal.status === "paused" ? "Resume goal" : "Pause goal"),
      testId: "goal-menu-pause",
    });
    if (!goal.routineId) {
      items.push({
        id: "track",
        label: t("Create tracking Routine"),
        testId: "goal-menu-track",
      });
    }
  }
  items.push({
    id: "delete",
    label: t("Delete goal"),
    danger: true,
    testId: "goal-menu-delete",
  });
  return items;
}
