import type { ComponentType } from "react";
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Compass,
  Globe,
  Heart,
  Home,
  Layers,
  Rocket,
  Sparkles,
  Wallet,
} from "lucide-react";
import { SPACE_ICON_IDS, type SpaceIconId } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";

const SPACE_ICON_MAP: Record<
  SpaceIconId,
  {
    Icon: ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
    paletteClass: string;
    label: string;
  }
> = {
  globe: { Icon: Globe, paletteClass: "space-icon-globe", label: "Web" },
  chart: { Icon: BarChart3, paletteClass: "space-icon-chart", label: "Analytics" },
  checklist: { Icon: CheckSquare, paletteClass: "space-icon-checklist", label: "Checklist" },
  calendar: { Icon: CalendarDays, paletteClass: "space-icon-calendar", label: "Schedule" },
  wallet: { Icon: Wallet, paletteClass: "space-icon-wallet", label: "Finance" },
  sparkles: { Icon: Sparkles, paletteClass: "space-icon-sparkles", label: "Creative" },
  book: { Icon: BookOpen, paletteClass: "space-icon-book", label: "Notes" },
  compass: { Icon: Compass, paletteClass: "space-icon-compass", label: "Explore" },
  home: { Icon: Home, paletteClass: "space-icon-home", label: "Room" },
  rocket: { Icon: Rocket, paletteClass: "space-icon-rocket", label: "Launch" },
  heart: { Icon: Heart, paletteClass: "space-icon-heart", label: "Wellness" },
  layers: { Icon: Layers, paletteClass: "space-icon-layers", label: "Board" },
};

export function inferSpaceIconId(
  title: string,
  explicit?: SpaceIconId | null,
): SpaceIconId {
  if (explicit && explicit in SPACE_ICON_MAP) return explicit;
  const lower = title.toLowerCase();
  if (/用量|账单|budget|billing|usage|chart|dashboard|仪表|指标|看板/.test(lower)) return "chart";
  if (/检查|演练|清单|checklist|runbook|todo|task|开关|切换/.test(lower)) return "checklist";
  if (/日程|行程|日历|calendar|schedule|trip|plan/.test(lower)) return "calendar";
  if (/钱|财务|消费|羊毛|优惠|wallet|finance|cost|price/.test(lower)) return "wallet";
  if (/房间|3d|home|room|空间/.test(lower)) return "home";
  if (/书|笔记|文档|指南|book|note|guide/.test(lower)) return "book";
  if (/健康|健身|习惯|health|heart|fitness/.test(lower)) return "heart";
  if (/项目|发布|launch|rocket|sprint/.test(lower)) return "rocket";
  return "globe";
}

export interface SpaceIconProps {
  title: string;
  icon?: SpaceIconId | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * Curated colorful app-style icon for interactive Spaces (44px in Space grid
 * cards, 28px in pinned left Rail slots, 36px in the icon picker).
 */
export function SpaceIcon({
  title,
  icon,
  size = "lg",
  className,
}: SpaceIconProps) {
  const id = inferSpaceIconId(title, icon);
  const spec = SPACE_ICON_MAP[id];
  const Icon = spec.Icon;
  const sizeClass =
    size === "sm"
      ? "size-7 rounded-8"
      : size === "md"
        ? "size-9 rounded-10"
        : "size-11 rounded-12";
  const iconClass =
    size === "sm" ? "size-4" : size === "md" ? "size-[18px]" : "size-[22px]";

  return (
    <span
      data-testid="space-icon"
      data-space-icon={id}
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]",
        sizeClass,
        spec.paletteClass,
        className,
      )}
    >
      <Icon className={iconClass} strokeWidth={1.75} aria-hidden />
    </span>
  );
}

export function SpaceIconPicker({
  value,
  onSelect,
}: {
  value: SpaceIconId;
  onSelect: (id: SpaceIconId) => void;
}) {
  const { t } = useI18n();
  return (
    <div
      data-testid="space-icon-picker"
      className="grid grid-cols-6 gap-2.5 py-1"
    >
      {SPACE_ICON_IDS.map((id) => {
        const selected = value === id;
        return (
          <button
            key={id}
            type="button"
            data-testid={`space-icon-option-${id}`}
            aria-label={t(SPACE_ICON_MAP[id].label)}
            aria-pressed={selected}
            onClick={() => onSelect(id)}
            className={cn(
              "inline-flex items-center justify-center rounded-14 p-1.5 transition-colors duration-150 hover:bg-fill-secondary",
              selected && "bg-fill-secondary ring-2 ring-accent",
            )}
          >
            <SpaceIcon title="" icon={id} size="md" />
          </button>
        );
      })}
    </div>
  );
}
