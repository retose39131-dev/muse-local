import { useState } from "react";
import {
  BarChart3,
  CalendarDays,
  CheckSquare,
  Kanban,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "../../lib/i18n";
import {
  SPACE_TEMPLATES,
  buildCreateSpacePrompt,
  type SpaceTemplateSpec,
} from "../../lib/space-prompts";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";
import { Textarea } from "../ui/textarea";

const TEMPLATE_ICONS: Record<SpaceTemplateSpec["id"], LucideIcon> = {
  checklist: CheckSquare,
  board: Kanban,
  schedule: CalendarDays,
  dashboard: BarChart3,
};

export function CreateSpaceDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const [idea, setIdea] = useState("");

  if (!open) return null;

  const submitPrompt = (description: string) => {
    const clean = description.trim();
    if (!clean) return;
    onSubmit(buildCreateSpacePrompt(t, clean));
    setIdea("");
    onClose();
  };

  return (
    <ModalDialog
      title={t("Create space")}
      onClose={onClose}
      testId="create-space-dialog"
      panelClassName="w-[min(460px,94vw)] rounded-[32px] bg-bg-primary p-6 shadow-elevation-3"
    >
      <DialogHeader
        title={t("Create space")}
        closeLabel={t("Close")}
        onClose={onClose}
      />
      <p className="mt-1 text-footnote text-text-secondary">
        {t(
          "Build an interactive dashboard, checklist, or mini-app that saves your progress.",
        )}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2">
        {SPACE_TEMPLATES.map((tpl) => {
          const Icon = TEMPLATE_ICONS[tpl.id];
          return (
            <Button
              key={tpl.id}
              type="button"
              variant="secondary"
              data-testid={`create-space-template-${tpl.id}`}
              onClick={() => setIdea(t(tpl.promptKey))}
              className="h-auto justify-start rounded-12 px-3 py-2.5 text-left text-footnote-medium"
            >
              <Icon data-icon="inline-start" className="text-accent" />
              <span className="truncate">{t(tpl.titleKey)}</span>
            </Button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-col gap-3">
        <Textarea
          data-testid="create-space-input"
          value={idea}
          onChange={(event) => setIdea(event.target.value)}
          placeholder={t("Describe the Space you want Muse to build…")}
          rows={3}
        />
        <Button
          type="button"
          size="lg"
          data-testid="create-space-submit"
          disabled={!idea.trim()}
          onClick={() => submitPrompt(idea)}
          className="h-11 w-full rounded-full"
        >
          <Sparkles data-icon="inline-start" />
          {t("Create space")}
        </Button>
      </div>
    </ModalDialog>
  );
}
