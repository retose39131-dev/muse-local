import { Maximize2, PanelLeft } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";

export interface SideChatToggleProps {
  open: boolean;
  onToggle: () => void;
}

/**
 * Top-left side-by-side chat toggle button shown on Feed, Ideas, and Goals
 * canvases, matching real Meta Muse's `[| ]` / Maximize control.
 */
export function SideChatToggle({ open, onToggle }: SideChatToggleProps) {
  const { t } = useI18n();
  const label = open ? t("Maximize") : t("Open side-by-side chat");
  return (
    <div className="sticky top-0 z-10 hidden h-12 items-center px-3 md:flex">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-testid="workspace-toggle-side-chat"
        aria-label={label}
        aria-pressed={open}
        title={label}
        onClick={onToggle}
        className="text-text-secondary hover:text-text-primary"
      >
        {open ? <Maximize2 strokeWidth={1.7} /> : <PanelLeft strokeWidth={1.7} />}
      </Button>
    </div>
  );
}
