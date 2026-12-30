import type { Translate } from "./i18n";

export interface SpaceTemplateSpec {
  id: "checklist" | "board" | "schedule" | "dashboard";
  titleKey: string;
  promptKey: string;
}

export const SPACE_TEMPLATES: readonly SpaceTemplateSpec[] = [
  {
    id: "checklist",
    titleKey: "Interactive checklist",
    promptKey:
      "An interactive runbook or checklist Space with progress summary, status filters, and checkable items",
  },
  {
    id: "board",
    titleKey: "Project tracker",
    promptKey:
      "A project tracker Space with grouped tasks, status switching, and editable notes",
  },
  {
    id: "schedule",
    titleKey: "Trip & schedule planner",
    promptKey:
      "A trip and schedule planner Space with timeline, checklist, and budget summary",
  },
  {
    id: "dashboard",
    titleKey: "Personal dashboard",
    promptKey:
      "A personal goal and budget dashboard Space with metric cards and editable entries",
  },
] as const;

export function buildCreateSpacePrompt(t: Translate, idea: string): string {
  return t(
    "Call create_space to build an interactive Space in Library → Spaces: {idea}. Use a clean responsive layout with persistent interactive controls.",
    { idea: idea.trim() },
  );
}

export function buildIterateSpacePrompt(
  t: Translate,
  artifact: { id: string; title: string },
  changeRequest = "",
): string {
  const changes = changeRequest.trim();
  if (!changes) {
    return t(
      "Update the Space \"{title}\" (ID: {id}) in my Library: ",
      {
        title: artifact.title,
        id: artifact.id,
      },
    );
  }
  return t(
    "Update the Space \"{title}\" (ID: {id}) in my Library with these changes: {changes}",
    {
      title: artifact.title,
      id: artifact.id,
      changes,
    },
  );
}
