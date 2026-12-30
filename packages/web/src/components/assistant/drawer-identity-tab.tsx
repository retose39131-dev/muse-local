import { Pencil } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { IdentityGradientCard } from "../common/identity-gradient-card";
import { Button } from "../ui/button";

export interface DrawerIdentityTabProps {
  profileName?: string;
  soulUpdatedAt: string | null;
  memoryUpdatedAt: string | null;
  onOpenSystemFile?: (path: string) => void;
}

function shortcutDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const year = String(date.getFullYear()).slice(2);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}.${day}.${year}`;
}

/**
 * Drawer Tab 2 ("Identity & Memory") matching real Meta Muse:
 * Top rounded-20 card showing assistant name + full-width soft-gray Edit pill,
 * followed by the two silk-sheen gradient square cards (Soul / Memory).
 */
export function DrawerIdentityTab({
  profileName = "Muse",
  soulUpdatedAt,
  memoryUpdatedAt,
  onOpenSystemFile,
}: DrawerIdentityTabProps) {
  const { t, locale } = useI18n();
  return (
    <div data-testid="assistant-identity-panel" className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-[20px] bg-fill-secondary p-4">
        <p className="truncate text-title-3 font-semibold text-text-primary">
          {profileName}
        </p>
        <Button
          type="button"
          variant="secondary"
          data-testid="identity-edit-identity"
          onClick={() => onOpenSystemFile?.("IDENTITY.md")}
          className="h-9 w-full bg-fill-secondary-elevated text-text-primary hover:bg-fill-secondary-elevated-hover"
        >
          <Pencil data-icon="inline-start" />
          {t("Edit")}
        </Button>
      </div>
      <div
        data-testid="identity-gradient-grid"
        className="grid w-full min-w-0 grid-cols-2 gap-3"
      >
        <IdentityGradientCard
          variant="soul"
          testId="identity-soul-card"
          title={locale === "zh-CN" ? "人设" : "SOUL"}
          subtitle={locale === "zh-CN" ? "请谨慎访问" : "ACCESS WITH CARE"}
          dateLabel={shortcutDate(soulUpdatedAt)}
          onClick={() => onOpenSystemFile?.("SOUL.md")}
        />
        <IdentityGradientCard
          variant="memory"
          testId="identity-memory-card"
          title={locale === "zh-CN" ? "记忆" : "MEMORY"}
          subtitle={locale === "zh-CN" ? "请谨慎访问" : "ACCESS WITH CARE"}
          dateLabel={shortcutDate(memoryUpdatedAt)}
          onClick={() => onOpenSystemFile?.("MEMORY.md")}
        />
      </div>
    </div>
  );
}
