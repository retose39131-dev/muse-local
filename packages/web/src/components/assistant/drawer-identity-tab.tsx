import { Pencil } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { IdentityGradientCard } from "../common/identity-gradient-card";
import { Button } from "../ui/button";

export interface DrawerIdentityTabProps {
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

export function DrawerIdentityTab({
  soulUpdatedAt,
  memoryUpdatedAt,
  onOpenSystemFile,
}: DrawerIdentityTabProps) {
  const { t, locale } = useI18n();
  return (
          <div data-testid="assistant-identity-panel" className="flex flex-col gap-3">
            <Button
              type="button"
              variant="secondary"
              data-testid="identity-edit-identity"
              onClick={() => onOpenSystemFile?.("IDENTITY.md")}
              className="h-10 w-full"
            >
              <Pencil data-icon="inline-start" />
              {t("Edit identity")}
            </Button>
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
